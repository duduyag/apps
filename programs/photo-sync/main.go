// Photo Sync - Windows background receiver.
// One EXE: double-click installs it for the current user, starts it hidden,
// and registers it to start at every Windows sign-in. No Python, no console.
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"rsc.io/qr"
)

const (
	version  = "2.0"
	port     = "8765"
	maxBytes = 8 << 30 // videos are streamed to disk, so size costs no memory
)

//go:embed index.html manifest.json icon.png admin.html
var assets embed.FS

type config struct {
	Token  string `json:"token"`  // key inside the phone link
	Secret string `json:"secret"` // protects the settings page's actions
	Folder string `json:"folder"`
}

type app struct {
	mu   sync.Mutex // guards cfg and file naming
	cfg  config
	quit chan struct{}
	once sync.Once
}

func cfgPath() string { return filepath.Join(dataDir(), "config.json") }

func random() string {
	b := make([]byte, 12)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func readConfig() (config, error) {
	var c config
	b, err := os.ReadFile(cfgPath())
	if err == nil {
		err = json.Unmarshal(b, &c)
	}
	return c, err
}

func writeConfig(c config) error {
	b, _ := json.MarshalIndent(c, "", "  ")
	tmp := cfgPath() + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, cfgPath())
}

// ensureConfig fills in what is missing. A ".token" file of the old Python
// version lying next to the EXE is adopted, so existing phone icons keep working.
func ensureConfig() (config, error) {
	c, err := readConfig()
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		log.Print("config unreadable, creating a new one: ", err)
		c = config{}
	}
	if c.Token == "" {
		if self, e := os.Executable(); e == nil {
			if b, e := os.ReadFile(filepath.Join(filepath.Dir(self), ".token")); e == nil {
				c.Token = strings.TrimSpace(string(b))
			}
		}
	}
	if c.Token == "" {
		c.Token = random()
	}
	if c.Secret == "" {
		c.Secret = random()
	}
	if c.Folder == "" {
		c.Folder = filepath.Join(desktopDir(), "iPhone Photos")
	}
	if err := os.MkdirAll(dataDir(), 0o755); err != nil {
		return c, err
	}
	return c, writeConfig(c)
}

func same(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func reply(w http.ResponseWriter, code int, v map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

var (
	badChars = regexp.MustCompile(`[^\p{L}\p{M}\p{N}_\- ]`)
	spaces   = regexp.MustCompile(`\s+`)
	extOK    = regexp.MustCompile(`^\.(jpe?g|png|hei[cf]|webp|gif|avif|tiff?|dng|bmp|mov|mp4|m4v|3gp|webm|avi|mkv)$`)
	extByTyp = map[string]string{
		"image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png", "image/heic": ".heic",
		"image/heif": ".heif", "image/webp": ".webp", "image/gif": ".gif",
		"video/quicktime": ".mov", "video/mp4": ".mp4",
	}
)

func clean(s string) string {
	if u, err := url.PathUnescape(s); err == nil {
		s = u
	}
	s = spaces.ReplaceAllString(strings.TrimSpace(badChars.ReplaceAllString(s, "")), "_")
	if r := []rune(s); len(r) > 60 {
		s = string(r[:60])
	}
	return s
}

func fileExt(r *http.Request) string {
	t, _, _ := strings.Cut(strings.ToLower(r.Header.Get("Content-Type")), ";")
	if e := extByTyp[strings.TrimSpace(t)]; e != "" {
		return e
	}
	name, _ := url.PathUnescape(r.Header.Get("X-Filename"))
	if e := strings.ToLower(filepath.Ext(name)); extOK.MatchString(e) {
		return e
	}
	return ".jpg"
}

func exists(p string) bool { _, err := os.Lstat(p); return err == nil }

// reserve picks a free name and creates its .part file, so two phones that
// upload in the same second never overwrite each other.
func (a *app) reserve(dir, stem, ext string) (final string, f *os.File, err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for n := 1; ; n++ {
		final = filepath.Join(dir, stem+ext)
		if n > 1 {
			final = filepath.Join(dir, fmt.Sprintf("%s_%d%s", stem, n, ext))
		}
		if exists(final) {
			continue
		}
		f, err = os.OpenFile(final+".part", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if errors.Is(err, os.ErrExist) {
			continue
		}
		return final, f, err
	}
}

func (a *app) upload(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	root := a.cfg.Folder
	a.mu.Unlock()
	if r.ContentLength <= 0 || r.ContentLength > maxBytes {
		reply(w, 413, map[string]any{"ok": false, "error": "empty or too large"})
		return
	}
	fail := func(code int, msg string, err error) {
		log.Print(msg, ": ", err)
		reply(w, code, map[string]any{"ok": false, "error": msg})
	}
	dir := filepath.Join(root, clean(r.Header.Get("X-Subfolder")))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fail(500, "folder not available", err)
		return
	}
	stem := time.Now().Format("2006-01-02_15-04-05")
	if p := clean(r.Header.Get("X-Prefix")); p != "" {
		stem = p + "_" + stem
	}
	final, f, err := a.reserve(dir, stem, fileExt(r))
	if err != nil {
		fail(500, "cannot write to folder", err)
		return
	}
	n, err := io.Copy(f, r.Body)
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil && n != r.ContentLength {
		err = io.ErrUnexpectedEOF
	}
	if err == nil {
		a.mu.Lock()
		err = os.Rename(final+".part", final) // appears complete, never half-written
		a.mu.Unlock()
	}
	if err != nil {
		os.Remove(final + ".part")
		fail(400, "upload interrupted", err)
		return
	}
	rel, _ := filepath.Rel(root, final)
	log.Printf("saved %s (%.1f MB)", rel, float64(n)/1048576)
	reply(w, 200, map[string]any{"ok": true, "name": rel})
}

func lanIPs() []string {
	var out []string
	if c, err := net.Dial("udp4", "10.255.255.255:1"); err == nil { // sends nothing
		out = append(out, c.LocalAddr().(*net.UDPAddr).IP.String())
		c.Close()
	}
	addrs, _ := net.InterfaceAddrs()
	for _, ad := range addrs {
		n, ok := ad.(*net.IPNet)
		if !ok || n.IP.To4() == nil || !n.IP.IsPrivate() {
			continue
		}
		if s := n.IP.String(); len(out) == 0 || out[0] != s {
			out = append(out, s)
		}
	}
	if len(out) == 0 {
		out = []string{"127.0.0.1"}
	}
	return out
}

// local: the settings page answers only to a browser on this same computer.
func local(r *http.Request) bool {
	h, _, _ := net.SplitHostPort(r.RemoteAddr)
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback() && r.Host == "127.0.0.1:"+port
}

var adminT = template.Must(template.ParseFS(assets, "admin.html"))

func (a *app) admin(w http.ResponseWriter, msg, bad string) {
	a.mu.Lock()
	c := a.cfg
	a.mu.Unlock()
	type link struct{ IP, URL string }
	var links []link
	for _, ip := range lanIPs() {
		links = append(links, link{ip, "http://" + ip + ":" + port + "/?k=" + url.QueryEscape(c.Token)})
	}
	var img template.URL
	if q, err := qr.Encode(links[0].URL, qr.M); err == nil {
		img = template.URL("data:image/png;base64," + base64.StdEncoding.EncodeToString(q.PNG()))
	}
	host, _ := os.Hostname()
	var b bytes.Buffer
	if err := adminT.Execute(&b, map[string]any{"C": c, "Main": links[0], "More": links[1:], "QR": img,
		"Msg": msg, "Bad": bad, "Auto": autostartOn(), "V": version, "Host": host}); err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Frame-Options", "DENY")
	w.Write(b.Bytes())
}

func (a *app) setFolder(p string) error {
	p = strings.Trim(strings.TrimSpace(p), `"`)
	if !filepath.IsAbs(p) {
		return errors.New("צריך נתיב מלא, למשל D:\\Photos או \\\\NAS\\Photos")
	}
	if err := os.MkdirAll(p, 0o755); err != nil {
		return err
	}
	t, err := os.CreateTemp(p, ".photosync-*")
	if err != nil {
		return err
	}
	t.Close()
	os.Remove(t.Name())
	a.mu.Lock()
	defer a.mu.Unlock()
	c := a.cfg
	c.Folder = filepath.Clean(p)
	if err := writeConfig(c); err != nil {
		return err
	}
	a.cfg = c
	return nil
}

func (a *app) stop() { a.once.Do(func() { close(a.quit) }) }

func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	static := func(name, typ string) {
		b, _ := assets.ReadFile(name)
		w.Header().Set("Content-Type", typ)
		w.Header().Set("Cache-Control", "no-store")
		w.Write(b)
	}
	if strings.HasPrefix(r.URL.Path, "/admin") {
		if !local(r) {
			http.NotFound(w, r)
			return
		}
		if r.Method == "GET" && r.URL.Path == "/admin" {
			a.admin(w, "", "")
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1<<16)
		if r.Method != "POST" || !same(r.PostFormValue("secret"), a.cfg.Secret) {
			http.Error(w, "forbidden", 403)
			return
		}
		switch r.URL.Path {
		case "/admin/open":
			os.MkdirAll(a.cfg.Folder, 0o755)
			openPath(a.cfg.Folder)
			a.admin(w, "התיקייה נפתחה.", "")
		case "/admin/folder":
			if err := a.setFolder(r.PostFormValue("folder")); err != nil {
				a.admin(w, "", "התיקייה לא נשמרה: "+err.Error())
			} else {
				a.admin(w, "נשמר. תמונות חדשות יגיעו לתיקייה הזו.", "")
			}
		case "/admin/autostart":
			if err := setAutostart(r.PostFormValue("on") == "1"); err != nil {
				a.admin(w, "", err.Error())
			} else {
				a.admin(w, "ההגדרה נשמרה.", "")
			}
		case "/admin/quit":
			fmt.Fprint(w, "ok")
			a.stop()
		case "/admin/uninstall":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprint(w, `<!doctype html><html lang="he" dir="rtl"><body style="font:20px system-ui;padding:40px">Photo Sync הוסרה. התמונות שלך נשארו במקומן.`)
			startSelf("--uninstall-quiet")
		default:
			http.NotFound(w, r)
		}
		return
	}
	authorized := func() bool {
		k := r.Header.Get("X-Token")
		if k == "" {
			k = r.URL.Query().Get("k")
		}
		return same(k, a.cfg.Token)
	}
	switch {
	case r.Method == "GET" && (r.URL.Path == "/" || r.URL.Path == "/index.html"):
		static("index.html", "text/html; charset=utf-8")
	case r.Method == "GET" && r.URL.Path == "/manifest.json":
		static("manifest.json", "application/manifest+json")
	case r.Method == "GET" && r.URL.Path == "/icon.png":
		static("icon.png", "image/png")
	case r.URL.Path == "/ping" || r.Method == "POST" && r.URL.Path == "/upload":
		if !authorized() {
			reply(w, 401, map[string]any{"ok": false, "error": "bad key"})
		} else if r.URL.Path == "/upload" {
			a.upload(w, r)
		} else {
			host, _ := os.Hostname()
			reply(w, 200, map[string]any{"ok": true, "host": host, "version": version})
		}
	default:
		reply(w, 404, map[string]any{"error": "not found"})
	}
}

func portBusy() bool {
	c, err := net.DialTimeout("tcp", "127.0.0.1:"+port, time.Second)
	if err == nil {
		c.Close()
	}
	return err == nil
}

// ours reports whether the program on the port is this one (same key).
func ours(c config) bool {
	cl := http.Client{Timeout: 3 * time.Second}
	res, err := cl.Get("http://127.0.0.1:" + port + "/ping?k=" + url.QueryEscape(c.Token))
	if err != nil {
		return false
	}
	defer res.Body.Close()
	var v struct{ Version string }
	json.NewDecoder(res.Body).Decode(&v)
	return res.StatusCode == 200 && v.Version != ""
}

func stopRunning() {
	c, err := readConfig()
	if err != nil || !portBusy() {
		return
	}
	cl := http.Client{Timeout: 5 * time.Second}
	if res, err := cl.PostForm("http://127.0.0.1:"+port+"/admin/quit", url.Values{"secret": {c.Secret}}); err == nil {
		res.Body.Close()
	}
	for i := 0; i < 40 && portBusy(); i++ {
		time.Sleep(250 * time.Millisecond)
	}
}

func serve() error {
	c, err := ensureConfig()
	if err != nil {
		return err
	}
	// A missing folder is not fatal: a NAS may come up after sign-in.
	if err := os.MkdirAll(c.Folder, 0o755); err != nil {
		log.Print("folder not available yet: ", err)
	}
	if portBusy() && ours(c) {
		return nil // already running
	}
	var ln net.Listener
	for i := 0; ; i++ {
		if ln, err = net.Listen("tcp4", "0.0.0.0:"+port); err == nil {
			break
		}
		if i == 60 {
			return err
		}
		time.Sleep(2 * time.Second)
	}
	a := &app{cfg: c, quit: make(chan struct{})}
	srv := &http.Server{Handler: a, ReadHeaderTimeout: 20 * time.Second, IdleTimeout: 2 * time.Minute}
	go func() {
		<-a.quit
		time.Sleep(300 * time.Millisecond)
		srv.Close()
	}()
	log.Printf("Photo Sync %s running, saving to %s", version, c.Folder)
	if err = srv.Serve(ln); errors.Is(err, http.ErrServerClosed) {
		log.Print("stopped")
		return nil
	}
	return err
}

func startLog() {
	os.MkdirAll(dataDir(), 0o755)
	p := filepath.Join(dataDir(), "photosync.log")
	if st, err := os.Stat(p); err == nil && st.Size() > 1<<20 {
		os.Rename(p, p+".old")
	}
	if f, err := os.OpenFile(p, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		log.SetOutput(f)
	}
}

func main() {
	startLog()
	arg := ""
	if len(os.Args) > 1 {
		arg = os.Args[1]
	}
	var err error
	switch arg {
	case "--run":
		err = serve()
	case "--uninstall":
		if ask("להסיר את Photo Sync מהמחשב?\nהתמונות שלך לא יימחקו.") {
			if err = uninstall(); err == nil {
				info("Photo Sync הוסרה.")
			}
		}
	case "--uninstall-quiet":
		time.Sleep(time.Second)
		err = uninstall()
	default:
		err = install()
	}
	if err != nil {
		log.Print("error: ", err)
		if arg != "--run" {
			info("משהו לא הצליח:\n" + err.Error())
		}
		os.Exit(1)
	}
}
