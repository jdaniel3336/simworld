import { DAY_LENGTH, sendCreatorReply } from './sim.js';

export function simulatedTime(tick) {
  const minutes = Math.floor(((tick / DAY_LENGTH * 1440) + 720) % 1440);
  return `Day ${Math.floor(tick / DAY_LENGTH) + 1} · ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

// Append rows once so updates never destroy a reply being typed or steal focus.
export function createInboxView(sim, root, selectReply) {
  const rows = new Map();
  let count = 0;
  return () => {
    while (count < sim.inbox.length) {
      const m = sim.inbox[count++];
      const row = document.createElement('article');
      row.className = `msg ${m.from === 'ai' ? 'ai' : 'user'}`;
      const meta = document.createElement('div');
      meta.className = 'meta';
      const label = m.kind === 'prayer' ? 'Completed prayer' : m.kind === 'creator_reply' ? 'Creator reply' : 'Earlier message';
      meta.textContent = `${label} · ${simulatedTime(m.tick)}${m.kind === 'prayer' ? ` · ${m.duration} ticks of prayer` : ''}`;
      const text = document.createElement('p');
      text.textContent = m.text;
      row.append(meta, text);
      if (m.kind === 'prayer') {
        const status = document.createElement('div');
        status.className = 'meta';
        const button = document.createElement('button');
        button.textContent = 'Reply';
        button.setAttribute('aria-label', `Reply to prayer from ${simulatedTime(m.tick)}`);
        button.onclick = () => selectReply(m);
        row.append(status, button);
        rows.set(m.id, { status, button });
      }
      root.append(row);
    }
    for (const [id, row] of rows) {
      const reply = sim.inbox.find((m) => m.kind === 'creator_reply' && m.prayerId === id);
      row.status.textContent = reply ? (reply.perceivedAt === null ? 'Response sent · awaiting perception' : 'Response perceived') : 'Unanswered · a response is optional';
      row.button.hidden = !!reply;
    }
  };
}

export { sendCreatorReply };
