//go:build !windows

// Stand-ins so the receiver can be tested on Linux and Mac.
package main

import (
	"errors"
	"os"
)

func dataDir() string         { return os.Getenv("PHOTOSYNC_DATA") }
func desktopDir() string      { return os.Getenv("PHOTOSYNC_DATA") }
func openPath(string)         {}
func startSelf(string) error  { return nil }
func autostartOn() bool       { return true }
func setAutostart(bool) error { return nil }
func info(string)             {}
func ask(string) bool         { return false }
func install() error          { return errors.New("windows only; use --run") }
func uninstall() error        { return nil }
