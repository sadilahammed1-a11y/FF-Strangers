const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5000 });
app.use(express.static('public'));

const waiting = new Set();
const online = new Map();   // friend key -> sockets
const banned = new Map();
const reports = new Map();
let visits = 0, messages = 0, reportCount = 0;

const ipOf = s => (s.handshake.headers['x-forwarded-for'] || s.handshake.address).split(',').pop().trim();
const fits = (a, b) => a.want === 'any' || a.want === b.gender;
const isGender = g => g === 'male' || g === 'female';
const isBanned = s => banned.get(ipOf(s)) > Date.now();

function leave(s) {
  waiting.delete(s);
  const p = s.partner;
  if (p) {
    s.partner = p.partner = null;
    p.emit('left');
  }
}

function pair(a, b) {
  leave(a);
  leave(b);
  a.partner = b;
  b.partner = a;
  a.asked = b.asked = a.invited = b.invited = null;
  a.emit('matched', b.data.gender);
  b.emit('matched', a.data.gender);
}

function unregister(s) {
  for (const k of s.keys) {
    const set = online.get(k);
    if (set) {
      set.delete(s);
      if (!set.size) online.delete(k);
    }
  }
  s.keys = [];
}

io.on('connection', s => {
  visits++;
  s.keys = [];
  let times = [];

  s.on('find', d => {
    if (isBanned(s)) return s.emit('banned');
    if (!d || !isGender(d.gender) || !['male', 'female', 'any'].includes(d.want)) return;
    leave(s);
    s.invited = null;
    s.data = { gender: d.gender, want: d.want };
    for (const o of waiting) {
      if (fits(s.data, o.data) && fits(o.data, s.data)) return pair(s, o);
    }
    waiting.add(s);
    s.emit('waiting');
  });

  s.on('msg', text => {
    if (!s.partner || typeof text !== 'string') return;
    const now = Date.now();
    times = times.filter(t => now - t < 5000);
    if (times.length >= 8) return s.emit('note', 'Please slow down.');
    times.push(now);
    text = text.trim().slice(0, 500);
    if (!text) return;
    if (/https?:|www\.|\.(com|net|org|xyz)\b/i.test(text)) return s.emit('note', 'Links are not allowed.');
    messages++;
    s.partner.emit('msg', text);
    s.emit('sent', text);
  });

  s.on('report', () => {
    if (!s.partner) return;
    const bad = ipOf(s.partner);
    const set = reports.get(bad) || new Set();
    reports.set(bad, set.add(ipOf(s)));
    reportCount++;
    if (set.size >= 3) {
      banned.set(bad, Date.now() + 24 * 3600 * 1000);
      reports.delete(bad);
    }
    leave(s);
    s.emit('note', 'Reported.');
  });

  s.on('friend', () => {
    const p = s.partner;
    if (!p) return;
    s.asked = p;
    if (p.asked !== s) {
      s.emit('note', 'Friend request sent.');
      return p.emit('note', 'Stranger wants to be friends. Tap "➕ Friend" to accept.');
    }
    const key = require('crypto').randomUUID();
    s.emit('friendAdded', key);
    p.emit('friendAdded', key);
    s.asked = p.asked = null;
  });

  s.on('register', keys => {
    if (!Array.isArray(keys)) return;
    unregister(s);
    s.keys = keys.filter(k => typeof k === 'string' && k.length <= 40).slice(0, 100);
    for (const k of s.keys) {
      if (!online.has(k)) online.set(k, new Set());
      online.get(k).add(s);
    }
  });

  s.on('invite', d => {
    if (isBanned(s)) return s.emit('banned');
    if (!d || !isGender(d.gender) || !s.keys.includes(d.key)) return;
    leave(s);
    s.data = { gender: d.gender, want: 'any' };
    const others = [...(online.get(d.key) || [])].filter(o => o !== s);
    if (!others.length) return s.emit('note', 'Your friend is offline. They need to open the website.');
    s.invited = d.key;
    others.forEach(o => o.emit('invite', d.key));
    s.emit('note', 'Invite sent. Waiting for your friend…');
  });

  s.on('accept', d => {
    if (isBanned(s)) return s.emit('banned');
    if (!d || !isGender(d.gender) || !s.keys.includes(d.key)) return;
    const o = [...(online.get(d.key) || [])].find(x => x !== s && x.invited === d.key);
    if (!o) return s.emit('note', 'This invite has expired.');
    s.data = { gender: d.gender, want: 'any' };
    pair(s, o);
  });

  s.on('decline', key => {
    if (!s.keys.includes(key)) return;
    for (const o of online.get(key) || []) {
      if (o !== s && o.invited === key) {
        o.invited = null;
        o.emit('note', 'Your friend declined the invite.');
      }
    }
  });

  s.on('stop', () => { s.invited = null; leave(s); });
  s.on('disconnect', () => { unregister(s); leave(s); });
});

app.get('/stats', (req, res) => {
  if (!process.env.ADMIN_KEY || req.query.key !== process.env.ADMIN_KEY) return res.sendStatus(404);
  res.type('text').send(`Online: ${io.engine.clientsCount}\nVisits: ${visits}\nMessages: ${messages}\nReports: ${reportCount}`);
});

server.listen(process.env.PORT || 3000);
