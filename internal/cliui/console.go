//go:build windows

// Package cliui is the installer's text output: colored console lines
// mirrored to install.log, plus a native message box for the no-console
// case (this binary targets the GUI subsystem, so a double click has no
// console attached at all).
package cliui

import (
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"

	"hugin/internal/paths"
)

var installLogPath = filepath.Join(paths.DataDirectory(), paths.InstallLogFile)

// InstallLogPath is exposed so the top-level error handler can point the
// user at it.
func InstallLogPath() string { return installLogPath }

var (
	kernel32       = syscall.NewLazyDLL("kernel32.dll")
	getConsoleMode = kernel32.NewProc("GetConsoleMode")
)

// consoleAttached reports whether stdout is a real console, via
// GetConsoleMode -- the GUI subsystem means there usually is none.
func consoleAttached() bool {
	var mode uint32
	ret, _, _ := getConsoleMode.Call(os.Stdout.Fd(), uintptr(unsafe.Pointer(&mode)))
	return ret != 0
}

func appendToLog(line string) {
	dir := filepath.Dir(installLogPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}

	f, err := os.OpenFile(installLogPath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()

	fmt.Fprintf(f, "%s %s\n", time.Now().UTC().Format(time.RFC3339), line)
}

// ShowMessageBox raises a native Win32 message box through user32.dll, without
// spawning another process.
func ShowMessageBox(title, message string) {
	if consoleAttached() {
		return
	}

	user32 := syscall.NewLazyDLL("user32.dll")
	messageBoxW := user32.NewProc("MessageBoxW")

	titlePtr, err1 := syscall.UTF16PtrFromString(title)
	messagePtr, err2 := syscall.UTF16PtrFromString(message)
	if err1 != nil || err2 != nil {
		return
	}

	const mbOk = 0x00000000
	const mbIconError = 0x00000010
	messageBoxW.Call(0, uintptr(unsafe.Pointer(messagePtr)), uintptr(unsafe.Pointer(titlePtr)), mbOk|mbIconError)
}
