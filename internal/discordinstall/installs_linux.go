package discordinstall

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"

	"hugin/internal/branches"
)

func resolveStable(dir string) (Install, error) {
	absolute, err := filepath.Abs(dir)
	if err != nil {
		return Install{}, err
	}
	appDir, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return Install{}, err
	}
	branch := branches.All[0]
	branch.Executable = "Discord"
	exe, err := os.Lstat(filepath.Join(appDir, branch.Executable))
	if err != nil || !exe.Mode().IsRegular() || exe.Mode().Perm()&0o111 == 0 {
		return Install{}, fmt.Errorf("no regular Discord executable in %s", appDir)
	}
	resources := filepath.Join(appDir, "resources")
	info, err := os.Lstat(resources)
	if err != nil || !info.IsDir() {
		return Install{}, fmt.Errorf("no resources directory in %s", appDir)
	}
	version := parseVersion(filepath.Base(appDir))
	return Install{
		Branch: branch, Base: filepath.Dir(appDir), AppDirectory: appDir,
		Resources: resources, Version: version, VersionText: versionText(version),
	}, nil
}

func StableAt(dir string) (Install, error) {
	install, err := resolveStable(dir)
	if err != nil {
		return Install{}, err
	}
	install.Running = IsInstallRunning(install)
	return install, nil
}

func discoverStable(base string, running map[string]bool) []Install {
	var candidates []Install
	for _, version := range versionsIn(base, branches.All[0]) {
		install, err := resolveStable(version.AppDirectory)
		if err != nil || !hasApp(install.Resources) {
			continue
		}
		install.Running = running[install.AppDirectory]
		candidates = append(candidates, install)
	}
	// The launcher can roll back to an older version and leave newer
	// directories on disk. Honor its selection among valid candidates.
	launcherTarget, err := filepath.EvalSymlinks(filepath.Join(base, "Discord"))
	if err == nil {
		selected := slices.IndexFunc(candidates, func(install Install) bool {
			return launcherTarget == filepath.Join(install.AppDirectory, install.Branch.Executable)
		})
		if selected > 0 {
			candidate := candidates[selected]
			copy(candidates[1:selected+1], candidates[:selected])
			candidates[0] = candidate
		}
	}
	return candidates
}

func FindInstalls() []Install {
	root, err := os.UserConfigDir()
	if err != nil {
		return nil
	}
	return discoverStable(filepath.Join(root, "discord"), runningDiscordApps())
}

func isInstallRunning(install Install) bool {
	return runningDiscordApps()[install.AppDirectory]
}
