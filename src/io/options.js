import { homedir } from 'node:os';
import { resolve } from 'node:path';

export function parseOptions(args, home = homedir()) {
  const options = {port:4270, cosRoot:`${home}/develop/.cos`, herdrPath:'herdr', skillPath:`${home}/.claude/skills/chief-of-staff/SKILL.md`, terminalApp:undefined, answers:'on', notify:'herdr', notifyPermission:'on'};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!['--port','--cos-root','--herdr','--gh','--skill-path','--terminal-app','--answers','--merge-auto','--notify','--notify-permission','--slack-heartbeat'].includes(key) || !value || value.startsWith('--')) throw new Error(`引数が不正です: ${key}`);
    if (key === '--port') {
      if (!/^\d+$/.test(value) || +value > 65535) throw new Error('port は 0〜65535 の整数です');
      options.port = +value;
    } else if (key === '--notify') {
      if(!['herdr','herdr-silent','none'].includes(value))throw new Error('notify は herdr / herdr-silent / none です');
      options.notify=value;
    } else if (key === '--notify-permission') {
      if(!['on','off'].includes(value))throw new Error('notify-permission は on または off です');
      options.notifyPermission=value;
    } else if (key === '--merge-auto') {
      if(!['on','off'].includes(value))throw new Error('merge-auto は on または off です');
      options.mergeAuto=value;
    } else if (key === '--answers') {
      if(!['on','off'].includes(value))throw new Error('answers は on または off です');
      options.answers=value;
    } else if (key === '--terminal-app') {
      options.terminalApp = value;
    } else {
      const expanded = value === '~' ? home : value.startsWith('~/') ? `${home}/${value.slice(2)}` : value;
      if (key === '--cos-root') options.cosRoot = resolve(expanded);
      else if(key==='--slack-heartbeat') options.slackHeartbeat=resolve(expanded);
      else if (key === '--skill-path') options.skillPath = resolve(expanded);
      else if(key==='--gh') options.ghPath=expanded.includes('/') ? resolve(expanded) : expanded;
      else options.herdrPath = expanded.includes('/') ? resolve(expanded) : expanded;
    }
  }
  return options;
}
