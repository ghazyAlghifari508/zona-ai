#!/usr/bin/env bash
# Phase 07 harness: send a prompt through the REAL composer via Chrome DevTools MCP.
# Prompt is read from stdin. Usage: send.sh [pageId] <<'EOF' ... EOF
# Real focus + keyboard typing (fill() desyncs this controlled composer).
# Mention-safe: only clears existing text, never wipes artifact-mention chips.
set -uo pipefail
PAGE="${1:-1}"
PROMPT="$(cat)"

if [ -z "${PROMPT//[$'\t\r\n ']}" ]; then
  echo "SEND_ERROR: empty prompt" >&2
  exit 2
fi

STATE_JS="() => { const ta=document.querySelector('[data-testid=composer-input]')||document.querySelector('textarea'); const s=document.querySelector('[data-testid=send-button]'); const chips=document.querySelectorAll('[data-testid=artifact-mention-chips] [data-testid^=mention-chip-]').length; return {len: ta?ta.value.length:0, disabled: s?s.disabled:null, chips, chipText: document.querySelector('[data-testid=artifact-mention-chips]')?.innerText.trim() ?? null}; }"
read_state() {
  mcp-chrome_devtools evaluate_script "$PAGE" --function "$STATE_JS" 2>/dev/null | grep -oE '\{.*\}' | tail -1 | tr -d '\\'
}

find_textbox() {
  mcp-chrome_devtools take_snapshot "$PAGE" 2>/dev/null \
    | grep -oE 'uid=[0-9_]+ textbox' | head -1 | sed -E 's/^uid=([0-9_]+).*/\1/'
}

TB="$(find_textbox)"
[ -z "$TB" ] && { echo "SEND_ERROR: textbox not found" >&2; exit 3; }

BEFORE="$(read_state)"
CHIPS_BEFORE="$(printf '%s' "$BEFORE" | grep -oE '"chips":[0-9]+' | grep -oE '[0-9]+')"
LEN_BEFORE="$(printf '%s' "$BEFORE" | grep -oE '"len":[0-9]+' | grep -oE '[0-9]+')"
echo "before: $BEFORE"

mcp-chrome_devtools click "$PAGE" "$TB" >/dev/null 2>&1
sleep 0.4
# Clear ONLY when text is present; Backspace on an empty composer deletes chips.
if [ "${LEN_BEFORE:-0}" -gt 0 ]; then
  mcp-chrome_devtools press_key "$PAGE" "Control+A" >/dev/null 2>&1
  mcp-chrome_devtools press_key "$PAGE" "Backspace" >/dev/null 2>&1
  sleep 0.3
fi
mcp-chrome_devtools type_text "$PAGE" "$PROMPT" >/dev/null 2>&1
sleep 1

STATE="$(read_state)"
echo "typed: $STATE"
if ! printf '%s' "$STATE" | grep -q '"disabled":false'; then
  echo "SEND_ERROR: send not enabled after typing: $STATE" >&2
  exit 4
fi
CHIPS_AFTER="$(printf '%s' "$STATE" | grep -oE '"chips":[0-9]+' | grep -oE '[0-9]+')"
if [ "${CHIPS_BEFORE:-0}" -gt 0 ] && [ "${CHIPS_AFTER:-0}" -lt "${CHIPS_BEFORE:-0}" ]; then
  echo "SEND_ERROR: mention chips lost (before=$CHIPS_BEFORE after=$CHIPS_AFTER)" >&2
  exit 7
fi

SNAP="$(mcp-chrome_devtools take_snapshot "$PAGE" 2>/dev/null)"
SB="$(printf '%s\n' "$SNAP" | grep 'button "Send message"' | grep -v 'disabled' | grep -oE 'uid=[0-9_]+' | head -1 | sed -E 's/uid=//')"
[ -z "$SB" ] && { echo "SEND_ERROR: enabled send uid not found" >&2; exit 5; }
mcp-chrome_devtools click "$PAGE" "$SB" >/dev/null 2>&1 || { echo "SEND_ERROR: click failed uid=$SB" >&2; exit 6; }
sleep 5
PATH_NOW="$(mcp-chrome_devtools evaluate_script "$PAGE" --function "() => location.pathname" 2>/dev/null | grep -oE '/chat/[a-f0-9-]+' | head -1)"
echo "SENT ok textbox=$TB send=$SB path=$PATH_NOW"
