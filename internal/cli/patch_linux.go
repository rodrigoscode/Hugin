package cli

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"

	"hugin/internal/cliui"
	"hugin/internal/discordinstall"
	"hugin/internal/injector"
	"hugin/internal/paths"
	"hugin/internal/updater"
)

func lockDirectory(path string) (func(), error) {
	dir, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(dir.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		dir.Close()
		return nil, fmt.Errorf("cannot lock %s: %w", path, err)
	}
	return func() { _ = dir.Close() }, nil
}

func linuxPatchTarget(dir string) (discordinstall.Install, error) {
	if dir != "" {
		return discordinstall.StableAt(dir)
	}
	installs := discordinstall.FindInstalls()
	if len(installs) == 0 {
		return discordinstall.Install{}, errors.New("Discord Stable not found; specify its application directory with --discord-dir")
	}
	var active *discordinstall.Install
	for i := range installs {
		if !installs[i].Running {
			continue
		}
		if active != nil {
			return discordinstall.Install{}, errors.New("multiple Discord versions are running; pass --discord-dir")
		}
		active = &installs[i]
	}
	if active != nil {
		return *active, nil
	}
	return installs[0], nil
}

// RunLinuxPatch applies or reverses the Linux patch with an on-disk recovery
// journal. A nil payload selects removal.
func RunLinuxPatch(dir string, payload *injector.Payload, opts injector.InstallOptions, noKill, noLaunch bool) (err error) {
	install, err := linuxPatchTarget(dir)
	if err != nil {
		return err
	}
	unlock, err := lockDirectory(install.Resources)
	if err != nil {
		return err
	}
	defer unlock()

	dataDir := paths.DataDirectory()
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return err
	}
	unlockData, err := lockDirectory(dataDir)
	if err != nil {
		return err
	}
	defer unlockData()

	// An interrupted operation can leave either archive absent until recovery.
	journal := filepath.Join(install.Resources, ".hugin-recovery")
	_, journalErr := os.Lstat(journal)
	if journalErr != nil && !os.IsNotExist(journalErr) {
		return journalErr
	}
	if os.IsNotExist(journalErr) {
		status := injector.Inspect(install)
		if err := checkLinuxPatchState(status); err != nil {
			return err
		}
		if payload == nil && status.State == injector.StateClean {
			cliui.Info("Discord is already unpatched.")
			return nil
		}
		if payload != nil && status.State == injector.StateOurs &&
			status.MarkerData.Version == opts.Version && status.MarkerData.PayloadHash == injector.HashPayload(*payload) &&
			(noLaunch || discordinstall.IsInstallRunning(install)) {
			renderer, readErr := os.ReadFile(filepath.Join(dataDir, paths.RendererFile))
			if readErr == nil && bytes.Equal(renderer, payload.RendererJS) {
				cliui.OK("Hugin is already installed: " + install.AppDirectory)
				return nil
			}
		}
	}

	var launchLog *os.File
	if !noLaunch {
		launchLog, err = os.OpenFile(filepath.Join(dataDir, "discord-launch.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		defer launchLog.Close()
	}

	args, wasRunning, err := discordinstall.StopLinux(install, noKill)
	if err != nil {
		return err
	}

	// Relaunch only after commit or successful rollback. If there was no
	// prior session, launch a fresh client after installing successfully.
	canLaunch := false
	defer func() {
		if noLaunch || !canLaunch || (!wasRunning && (err != nil || payload == nil)) {
			return
		}
		if launchErr := discordinstall.LaunchLinux(install, args, launchLog); launchErr != nil {
			err = errors.Join(err, fmt.Errorf("start Discord: %w", launchErr))
			return
		}
		cliui.OK("Discord started: " + install.AppDirectory)
	}()

	if err := updater.Recover(journal); err != nil {
		return err
	}
	canLaunch = true

	status := injector.Inspect(install)
	if err := checkLinuxPatchState(status); err != nil {
		return err
	}
	if payload == nil && status.State == injector.StateClean {
		cliui.Info("Discord is already unpatched.")
		return nil
	}

	targets := []string{status.Asar, status.Backup}
	if payload != nil {
		for _, name := range []string{paths.RendererFile, paths.SoundsDirectory, paths.FontsDirectory} {
			targets = append(targets, filepath.Join(dataDir, name))
		}
	}

	transaction, err := updater.Begin(journal, targets)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			if rollbackErr := transaction.Rollback(); rollbackErr != nil {
				canLaunch = false
				err = errors.Join(err, rollbackErr)
			}
		}
	}()

	if payload == nil {
		if _, err := injector.RemovePatch(install, injector.UninstallOptions{}); err != nil {
			return err
		}
	} else if _, err := injector.ApplyPatch(install, *payload, opts); err != nil {
		return err
	}
	if err := transaction.Commit(); err != nil {
		return err
	}
	if payload == nil {
		cliui.OK("Discord restored: " + install.AppDirectory)
	} else {
		cliui.OK("Hugin installed: " + install.AppDirectory)
	}
	return nil
}

func checkLinuxPatchState(status injector.Status) error {
	if status.StaleBackup {
		return errors.New("both app.asar and _app.asar exist; inspect this installation before changing it")
	}
	switch status.State {
	case injector.StateClean, injector.StateOurs:
		return nil
	case injector.StateForeign:
		return errors.New("another mod owns app.asar; remove it before changing this installation")
	default:
		return fmt.Errorf("cannot patch Discord in state %s: %s", status.State, status.Reason)
	}
}
