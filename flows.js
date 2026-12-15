// Flow colors and the flow-string parser. Kept apart from scene.js so the
// page can render before the 3D library loads.

export const FLOW_COLORS = {
  req: '#ee9a3f', res: '#6fb35c', push: '#a774d6', sync: '#3d8fdb', hs: '#2fae9c', miss: '#a39a90', fail: '#e2523f',
};

export function parseFlows(list = []) {
  const out = [];
  list.forEach((beat, bi) => {
    beat.split('|').forEach((s) => {
      const m = s.trim().match(/^(\w+)>(\w+):(\w+)(?:\*(\d+))?(?::(.*))?$/);
      if (!m) { console.warn('bad flow', s); return; }
      out.push({ from: m[1], to: m[2], kind: m[3], n: +(m[4] || 1), label: (m[5] || '').trim(), beat: bi });
    });
  });
  return out;
}
