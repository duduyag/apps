package main

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
)

const (
	runKey  = `Software\Microsoft\Windows\CurrentVersion\Run`
	uninKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\PhotoSync`
	adminU  = "http://127.0.0.1:" + port + "/admin"
)

func dataDir() string {
	d, err := windows.KnownFolderPath(windows.FOLDERID_LocalAppData, 0)
	if err != nil {
		d = os.Getenv("LOCALAPPDATA")
	}
	return filepath.Join(d, "PhotoSync")
}

// desktopDir is the Desktop the user sees, also when OneDrive moved it.
func desktopDir() string {
	d, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0)
	if err != nil {
		d = filepath.Join(os.Getenv("USERPROFILE"), "Desktop")
	}
	return d
}

func exePath() string { return filepath.Join(dataDir(), "PhotoSync.exe") }

func box(s string, flags uint32) int32 {
	t, _ := windows.UTF16PtrFromString(s)
	c, _ := windows.UTF16PtrFromString("Photo Sync")
	const rtl = 0x100000 | 0x80000 // MB_RTLREADING | MB_RIGHT
	r, _ := windows.MessageBox(0, t, c, flags|rtl|windows.MB_SETFOREGROUND)
	return r
}
func info(s string)     { box(s, windows.MB_ICONINFORMATION) }
func ask(s string) bool { return box(s, windows.MB_YESNO|windows.MB_ICONQUESTION) == 6 }

func openPath(p string) {
	v, _ := windows.UTF16PtrFromString("open")
	f, err := windows.UTF16PtrFromString(p)
	if err == nil {
		windows.ShellExecute(0, v, f, nil, nil, windows.SW_SHOWNORMAL)
	}
}

func startSelf(arg string) error {
	c := exec.Command(exePath(), arg)
	c.Dir = dataDir()
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP}
	if err := c.Start(); err != nil {
		return err
	}
	return c.Process.Release()
}

func autostartOn() bool { return regHas(runKey, "PhotoSync") }

func setAutostart(on bool) error {
	if on {
		return regSetString(runKey, "PhotoSync", `"`+exePath()+`" --run`)
	}
	return regDelete(runKey, "PhotoSync")
}

func shortcut() string { return filepath.Join(desktopDir(), "Photo Sync.url") }

func copySelf(self string) error {
	var err error
	for i := 0; i < 20; i++ { // the stopped copy may hold the file for a moment
		if err = copyFile(self, exePath()); err == nil {
			return nil
		}
		time.Sleep(300 * time.Millisecond)
	}
	return err
}

func copyFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(to)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if e := out.Close(); err == nil {
		err = e
	}
	return err
}

func install() error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	installed := strings.EqualFold(self, exePath())
	stopRunning()
	for portBusy() {
		if box("גרסה ישנה של Photo Sync עדיין פועלת במחשב.\n\n"+
			"1. אם יש חלון שחור פתוח (\u202astart-windows.bat\u202c), סגור אותו.\n"+
			"2. אם התקנת את הגרסה שרצה ברקע, הפעל בתיקייה שלה את \u202a3-stop-and-uninstall.bat\u202c.\n\n"+
			"אחר כך לחץ Retry (נסה שוב). התמונות לא יימחקו.", windows.MB_RETRYCANCEL|windows.MB_ICONWARNING) != 4 {
			return nil
		}
	}
	if _, err = ensureConfig(); err != nil {
		return err
	}
	if !installed {
		if err = copySelf(self); err != nil {
			return err
		}
		if err = setAutostart(true); err != nil {
			return err
		}
		for n, v := range map[string]string{"DisplayName": "Photo Sync", "DisplayVersion": version, "Publisher": "Dudu Yagudayev",
			"DisplayIcon": exePath(), "InstallLocation": dataDir(), "UninstallString": `"` + exePath() + `" --uninstall`} {
			if err := regSetString(uninKey, n, v); err != nil {
				return err
			}
		}
		os.WriteFile(shortcut(), []byte("[InternetShortcut]\r\nURL="+adminU+"\r\nIconIndex=0\r\nIconFile="+exePath()+"\r\n"), 0o644)
	}
	if err = startSelf("--run"); err != nil {
		return err
	}
	for i := 0; i < 60; i++ {
		if portBusy() {
			openPath(adminU)
			return nil
		}
		time.Sleep(250 * time.Millisecond)
	}
	return errors.New("התוכנה הותקנה אבל לא עלתה. פרטים בקובץ:\n" + filepath.Join(dataDir(), "photosync.log"))
}

func uninstall() error {
	stopRunning()
	if err := setAutostart(false); err != nil {
		return err
	}
	regDeleteTree(uninKey)
	os.Remove(shortcut())
	os.Remove(cfgPath())
	// A running EXE cannot delete itself; it can be renamed, and Windows
	// removes what is left at the next restart (when permitted).
	old := filepath.Join(dataDir(), "removed.old")
	os.Remove(old)
	if os.Rename(exePath(), old) == nil {
		if p, err := windows.UTF16PtrFromString(old); err == nil {
			windows.MoveFileEx(p, nil, windows.MOVEFILE_DELAY_UNTIL_REBOOT)
		}
	}
	return nil
}
