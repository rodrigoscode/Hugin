package cli

import (
	"os"
	"path/filepath"
	"testing"

	"hugin/internal/discordinstall"
	"hugin/internal/injector"
	"hugin/internal/updater"
)

func TestLinuxUninstallRecoversInterruptedInstall(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(root, "config"))
	dir := filepath.Join(root, "app-1.0.176")
	resources := filepath.Join(dir, "resources")
	if err := os.MkdirAll(resources, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "Discord"), nil, 0o755); err != nil {
		t.Fatal(err)
	}
	install, err := discordinstall.StableAt(dir)
	if err != nil {
		t.Fatal(err)
	}
	paths := injector.PatchPaths(install)
	if err := os.WriteFile(paths.Asar, []byte("original Discord archive"), 0o644); err != nil {
		t.Fatal(err)
	}
	journal := filepath.Join(resources, ".hugin-recovery")
	if _, err := updater.Begin(journal, []string{paths.Asar, paths.Backup}); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(paths.Asar, paths.Backup); err != nil {
		t.Fatal(err)
	}

	if err := RunLinuxPatch(dir, nil, injector.InstallOptions{}, false, true); err != nil {
		t.Fatal(err)
	}
	archive, err := os.ReadFile(paths.Asar)
	if err != nil || string(archive) != "original Discord archive" {
		t.Fatalf("original Discord archive was not restored: %q, %v", archive, err)
	}
	for _, path := range []string{paths.Backup, journal} {
		if _, err := os.Lstat(path); !os.IsNotExist(err) {
			t.Fatalf("%s still exists or cannot be inspected: %v", path, err)
		}
	}
}
