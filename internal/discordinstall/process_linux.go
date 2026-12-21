package discordinstall

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

func discordProcessDir(proc string) string {
	exe, err := os.Readlink(filepath.Join(proc, "exe"))
	if err != nil {
		return ""
	}
	exe = strings.TrimSuffix(exe, " (deleted)")
	if filepath.Base(exe) != "Discord" {
		return ""
	}
	return filepath.Dir(exe)
}

func discordProcesses() (map[string][]int, error) {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil, err
	}
	apps := make(map[string][]int)
	for _, entry := range entries {
		pid, err := strconv.Atoi(entry.Name())
		if err != nil {
			continue
		}
		if dir := discordProcessDir(filepath.Join("/proc", entry.Name())); dir != "" {
			apps[dir] = append(apps[dir], pid)
		}
	}
	return apps, nil
}

func runningDiscordApps() map[string]bool {
	processes, _ := discordProcesses()
	apps := make(map[string]bool, len(processes))
	for dir := range processes {
		apps[dir] = true
	}
	return apps
}

// StopLinux closes processes from the selected installation only. It returns
// the browser process's graphics and profile flags for the next launch.
func StopLinux(install Install, noKill bool) (args []string, wasRunning bool, err error) {
	apps, err := discordProcesses()
	if err != nil {
		return nil, false, err
	}
	pids := apps[install.AppDirectory]
	if len(pids) == 0 {
		return nil, false, nil
	}
	if noKill {
		return nil, false, errors.New("Discord is running; close it or omit --no-kill")
	}

	for _, pid := range pids {
		proc := filepath.Join("/proc", strconv.Itoa(pid))
		raw, err := os.ReadFile(filepath.Join(proc, "cmdline"))
		if err != nil || len(raw) == 0 {
			continue
		}
		argv := strings.Split(strings.TrimRight(string(raw), "\x00"), "\x00")
		isChild := false
		for _, arg := range argv[1:] {
			if strings.HasPrefix(arg, "--type=") {
				isChild = true
				break
			}
		}
		if !isChild {
			args = restartFlags(argv[1:])
			break
		}
	}

	var signalErrors []error
	for _, pid := range pids {
		proc, err := os.FindProcess(pid)
		if err != nil {
			signalErrors = append(signalErrors, err)
			continue
		}
		// The PID may have exited since enumeration. Recheck its executable
		// after obtaining a process handle and before sending the signal.
		if discordProcessDir(filepath.Join("/proc", strconv.Itoa(pid))) == install.AppDirectory {
			if err := proc.Signal(syscall.SIGTERM); err != nil && !errors.Is(err, os.ErrProcessDone) {
				signalErrors = append(signalErrors, err)
			}
		}
		_ = proc.Release()
	}
	if len(signalErrors) != 0 {
		return nil, false, errors.Join(signalErrors...)
	}

	deadline := time.Now().Add(5 * time.Second)
	for {
		apps, err := discordProcesses()
		if err != nil {
			return nil, false, err
		}
		if len(apps[install.AppDirectory]) == 0 {
			return args, true, nil
		}
		if time.Now().After(deadline) {
			return nil, false, fmt.Errorf("Discord did not exit: %s", install.AppDirectory)
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func restartFlags(argv []string) []string {
	var flags []string
	for i := 0; i < len(argv); i++ {
		arg := argv[i]
		name, _, hasValue := strings.Cut(arg, "=")
		switch name {
		case "--ozone-platform", "--ozone-platform-hint", "--user-data-dir":
			if hasValue {
				flags = append(flags, arg)
			} else if i+1 < len(argv) && !strings.HasPrefix(argv[i+1], "-") {
				flags = append(flags, arg, argv[i+1])
				i++
			}
		case "--disable-gpu", "--enable-wayland-ime":
			flags = append(flags, arg)
		}
	}
	return flags
}

func LaunchLinux(install Install, args []string, output *os.File) error {
	cmd := exec.Command(filepath.Join(install.AppDirectory, install.Branch.Executable), args...)
	cmd.Dir = install.AppDirectory
	cmd.Stdout = output
	cmd.Stderr = output
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
