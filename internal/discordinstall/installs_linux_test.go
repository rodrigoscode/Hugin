package discordinstall

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDiscoverStableKeepsRunningOlderVersion(t *testing.T) {
	base := t.TempDir()
	for _, name := range []string{"app-1.0.9", "app-1.0.10", "app-1.0.11"} {
		dir := filepath.Join(base, name)
		resources := filepath.Join(dir, "resources")
		if err := os.MkdirAll(resources, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(resources, "app.asar"), nil, 0o644); err != nil {
			t.Fatal(err)
		}
		if name != "app-1.0.11" {
			if err := os.WriteFile(filepath.Join(dir, "Discord"), nil, 0o755); err != nil {
				t.Fatal(err)
			}
		}
	}

	running := filepath.Join(base, "app-1.0.9")
	installs := discoverStable(base, map[string]bool{running: true})
	if len(installs) != 2 || installs[0].VersionText != "1.0.10" ||
		installs[0].Running || installs[1].VersionText != "1.0.9" || !installs[1].Running {
		t.Fatalf("unexpected Discord installations: %+v", installs)
	}

	launcher := filepath.Join(base, "Discord")
	if err := os.Symlink(filepath.Join("app-1.0.9", "Discord"), launcher); err != nil {
		t.Fatal(err)
	}
	installs = discoverStable(base, nil)
	if len(installs) != 2 || installs[0].AppDirectory != running || installs[0].Running ||
		installs[1].VersionText != "1.0.10" {
		t.Fatalf("expected the launcher's version first: %+v", installs)
	}

	if err := os.Remove(launcher); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join("app-1.0.11", "Discord"), launcher); err != nil {
		t.Fatal(err)
	}
	installs = discoverStable(base, nil)
	if len(installs) != 2 || installs[0].VersionText != "1.0.10" {
		t.Fatalf("expected the newest valid version for a dangling launcher link: %+v", installs)
	}
}
