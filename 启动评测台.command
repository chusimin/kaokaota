#!/bin/zsh
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:$PATH"
exec node start.mjs
