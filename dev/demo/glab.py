#!/usr/bin/env python3
"""The demo's `glab`: the demo has no GitLab project, so it refuses everything and the real glab never runs there."""
import sys

print("glab: not a GitLab project (the demo has none)", file=sys.stderr)
sys.exit(1)
