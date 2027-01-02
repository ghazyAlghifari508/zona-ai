#!/usr/bin/env bash
set -uo pipefail
P=2
GOTO(){ mcp-chrome_devtools navigate_page $P --type url --url "$1" --timeout 60000 >/dev/null 2>&1; sleep 4; }
STATE(){
  mcp-chrome_devtools evaluate_script $P --function "() => ({ path: location.pathname, msgs: document.querySelectorAll('[data-testid=message-list] article').length, header: document.querySelector('[data-testid=artifact-header-title]')?.textContent ?? null, version: document.querySelector('[data-testid=artifact-version-select]')?.selectedOptions[0].textContent ?? null, frames: document.querySelectorAll('[data-testid=design-frame]').length, sel: [...document.querySelectorAll('[data-testid^=design-frame-label-]')].filter(x=>x.getAttribute('aria-pressed')==='true').map(x=>x.getAttribute('data-testid')), pdf: !!document.querySelector('[data-testid=pdf-preview]'), tasks: document.querySelectorAll('[data-testid^=task-item-]').length, chip: (document.querySelector('[data-testid=composer]')?.innerText||'').split('\n')[0] })" 2>&1 | grep -oE '\{.*\}' | tail -1
}
OPEN(){ local U; U=$(mcp-chrome_devtools take_snapshot $P 2>/dev/null | grep -iE "button \"Buka" | grep -iE "$1" | grep -oE 'uid=[0-9_]+' | head -1 | sed -E 's/uid=//'); [ -z "$U" ] && { echo "OPEN_MISS:$1"; return; }; mcp-chrome_devtools click $P "$U" >/dev/null 2>&1; sleep 3; }
