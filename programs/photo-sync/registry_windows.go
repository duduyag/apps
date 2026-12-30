package main

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

// The few HKEY_CURRENT_USER operations the installer needs.
var (
	advapi  = windows.NewLazySystemDLL("advapi32.dll")
	regSet  = advapi.NewProc("RegSetKeyValueW") // creates the key when missing
	regGet  = advapi.NewProc("RegGetValueW")
	regDel  = advapi.NewProc("RegDeleteKeyValueW")
	regTree = advapi.NewProc("RegDeleteTreeW")
)

const hkcu = uintptr(windows.HKEY_CURRENT_USER)

func regErr(r uintptr) error {
	if r == 0 {
		return nil
	}
	return windows.Errno(r)
}

func u16(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }

func regSetString(key, name, val string) error {
	v, err := windows.UTF16FromString(val)
	if err != nil {
		return err
	}
	r, _, _ := regSet.Call(hkcu, uintptr(unsafe.Pointer(u16(key))), uintptr(unsafe.Pointer(u16(name))),
		windows.REG_SZ, uintptr(unsafe.Pointer(&v[0])), uintptr(len(v)*2))
	return regErr(r)
}

func regHas(key, name string) bool {
	const anyType = 0xffff
	r, _, _ := regGet.Call(hkcu, uintptr(unsafe.Pointer(u16(key))), uintptr(unsafe.Pointer(u16(name))), anyType, 0, 0, 0)
	return r == 0
}

func regDelete(key, name string) error {
	r, _, _ := regDel.Call(hkcu, uintptr(unsafe.Pointer(u16(key))), uintptr(unsafe.Pointer(u16(name))))
	if err := regErr(r); err != windows.ERROR_FILE_NOT_FOUND {
		return err
	}
	return nil
}

func regDeleteTree(key string) error {
	r, _, _ := regTree.Call(hkcu, uintptr(unsafe.Pointer(u16(key))))
	return regErr(r)
}
