package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func withoutEnv(env []string, keys ...string) []string {
	out := make([]string, 0, len(env)+2)
	for _, entry := range env {
		keep := true
		for _, key := range keys {
			prefix := key + "="
			if len(entry) >= len(prefix) && strings.EqualFold(entry[:len(prefix)], prefix) {
				keep = false
				break
			}
		}
		if keep {
			out = append(out, entry)
		}
	}
	return out
}

func main() {
	exe, err := os.Executable()
	if err != nil {
		fmt.Fprintln(os.Stderr, "Rume could not locate its launcher:", err)
		os.Exit(1)
	}
	root := filepath.Dir(filepath.Dir(exe))
	if filepath.Base(filepath.Dir(exe)) == "bin" {
		root = filepath.Dir(filepath.Dir(exe))
	} else {
		root = filepath.Dir(exe)
	}
	node := filepath.Join(root, "runtime", "node.exe")
	cli := filepath.Join(root, "app", "bin", "habiff-rume.mjs")
	if _, err := os.Stat(node); err != nil {
		fmt.Fprintln(os.Stderr, "Rume's bundled Node.js runtime is missing:", node)
		os.Exit(1)
	}
	if _, err := os.Stat(cli); err != nil {
		fmt.Fprintln(os.Stderr, "Rume's CLI is missing:", cli)
		os.Exit(1)
	}
	args := os.Args[1:]
	if len(args) == 0 {
		args = []string{"open"}
	}
	cmd := exec.Command(node, append([]string{cli}, args...)...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Env = append(withoutEnv(os.Environ(), "HABIFF_RUME_LAUNCHER", "HABIFF_RUME_BUNDLED_NODE"), "HABIFF_RUME_LAUNCHER="+exe, "HABIFF_RUME_BUNDLED_NODE="+node)
	if err := cmd.Run(); err != nil {
		if exit, ok := err.(*exec.ExitError); ok {
			os.Exit(exit.ExitCode())
		}
		fmt.Fprintln(os.Stderr, "Could not start Rume:", err)
		os.Exit(1)
	}
}