export function permissionScreen({command=['demo-build --preview \\', '  --out ./tmp/demo'],description=['Run shell command'],notice=["A variable in braces can't be checked before it runs"],widen=false}={}) {
  const line='─'.repeat(42),dash='╌'.repeat(42);
  return [line,' Bash command · from the demo agent',...description.map(s=>' '+s),dash,...command.map(s=>s?' │ '+s:' │'),dash,...notice.map(s=>' '+s),'',' Do you want to proceed?',' ❯ 1. Yes',...(widen?["   2. Yes, and don't ask again for demo-build commands in /tmp/demo",'   3. No']:['   2. No']),'',' Esc to cancel · Tab to amend · ctrl+x ctrl+k twice to stop background agents',''].join('\n');
}
