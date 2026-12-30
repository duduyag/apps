package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestUpload(t *testing.T) {
	d := t.TempDir()
	t.Setenv("PHOTOSYNC_DATA", d)
	c, err := ensureConfig()
	if err != nil {
		t.Fatal(err)
	}
	if c2, _ := ensureConfig(); c2 != c {
		t.Fatal("key changed on restart")
	}
	a := &app{cfg: c, quit: make(chan struct{})}
	s := httptest.NewServer(a)
	defer s.Close()
	up := func(tok, sub, body string) int {
		r, _ := http.NewRequest("POST", s.URL+"/upload", strings.NewReader(body))
		r.Header.Set("X-Token", tok)
		r.Header.Set("Content-Type", "image/jpeg")
		r.Header.Set("X-Prefix", "%D7%93%D7%95%D7%93%D7%95%20%D7%99")
		r.Header.Set("X-Subfolder", sub)
		res, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Error(err)
			return 0
		}
		res.Body.Close()
		return res.StatusCode
	}
	if up("wrong", "", "x") != 401 {
		t.Fatal("wrong key accepted")
	}
	var wg sync.WaitGroup
	for i := 0; i < 30; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if n := up(c.Token, "..%2F..%2Fx", fmt.Sprint("photo", i)); n != 200 {
				t.Error(n)
			}
		}()
	}
	wg.Wait()
	fs, _ := filepath.Glob(filepath.Join(c.Folder, "x", "דודו_י_*.jpg"))
	seen := map[string]bool{}
	for _, f := range fs {
		b, _ := os.ReadFile(f)
		seen[string(b)] = true
	}
	if len(seen) != 30 {
		t.Fatalf("saved %d of 30", len(seen))
	}
	// settings page must refuse a non-matching host
	res, _ := http.Get(s.URL + "/admin")
	if res.StatusCode != 404 {
		t.Fatal("admin exposed")
	}
	if err := a.setFolder("relative"); err == nil {
		t.Fatal("relative folder accepted")
	}
}
