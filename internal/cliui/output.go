package cliui

import (
	"fmt"
	"os"
	"regexp"
)

const esc = "\x1b"

var ansiPattern = regexp.MustCompile(esc + `\[[0-9;]*m`)
var useColor = consoleAttached() && os.Getenv("NO_COLOR") == ""

func paint(code, text string) string {
	if !useColor {
		return text
	}
	return esc + "[" + code + "m" + text + esc + "[0m"
}

// emit prints text and mirrors a colorless copy to install.log, the only trace
// left when the GUI-subsystem binary runs without a console.
func emit(text string) {
	fmt.Println(text)
	appendToLog(ansiPattern.ReplaceAllString(text, ""))
}

func Title(text string)              { emit(paint("1;36", "\n  "+text)) }
func OK(text string)                 { emit("  " + paint("32", "OK") + "   " + text) }
func Warn(text string)               { emit("  " + paint("33", "!") + "    " + text) }
func Fail(text string)               { recordFailure(text) }
func Info(text string)               { emit("       " + paint("90", text)) }
func Plain(text string)              { emit("  " + text) }
func Paint(code, text string) string { return paint(code, text) }

// lastFailure keeps the most recent Fail line, so a double-click run -- no
// console attached -- can still say what went wrong instead of just exiting.
var lastFailure string

func recordFailure(text string) {
	lastFailure = text
	emit("  " + paint("31", "X") + "    " + text)
}

// LastFailure is the text of the most recent Fail call, or "" if none.
func LastFailure() string { return lastFailure }
