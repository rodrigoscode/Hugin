package updater

import "testing"

func TestOperationLockIsExclusiveAndReusable(t *testing.T) {
	dir := t.TempDir()
	unlock, err := Lock(dir)
	if err != nil {
		t.Fatal(err)
	}
	if second, err := Lock(dir); err == nil {
		second()
		t.Fatal("two operations own the lock")
	}
	unlock()
	next, err := Lock(dir)
	if err != nil {
		t.Fatal(err)
	}
	next()
}
