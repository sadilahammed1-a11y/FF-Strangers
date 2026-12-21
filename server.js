const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5000 });
app.use(express.static('public'));

const waiting = new Set();
const banned = new Map();   // ip -> ব্লক শেষ হওয়ার সময়
const reports = new Map();  // ip -> যারা রিপোর্ট করেছে

// Render-এর মতো প্রক্সির পেছনে আসল IP হলো তালিকার শেষেরটা
const ipOf = s => (s.handshake.headers['x-forwarded-for'] || s.handshake.address).split(',').pop().trim();

const fits = (a, b) => a.want === 'any' || a.want === b.gender;

function leave(s) {
  waiting.delete(s);
  const p = s.partner;
  if (p) {
    s.partner = p.partner = null;
    p.emit('left');
  }
}

function find(s) {
  leave(s);
  for (const o of waiting) {
    if (fits(s.data, o.data) && fits(o.data, s.data)) {
      waiting.delete(o);
      s.partner = o;
      o.partner = s;
      s.emit('matched', o.data.gender);
      o.emit('matched', s.data.gender);
      return;
    }
  }
  waiting.add(s);
  s.emit('waiting');
}

io.on('connection', s => {
  const ip = ipOf(s);
  let times = [];

  s.on('find', d => {
    if (banned.get(ip) > Date.now()) return s.emit('banned');
    if (!d || !['male', 'female'].includes(d.gender) || !['male', 'female', 'any'].includes(d.want)) return;
    s.data = { gender: d.gender, want: d.want };
    find(s);
  });

  s.on('msg', text => {
    if (!s.partner || typeof text !== 'string') return;
    const now = Date.now();
    times = times.filter(t => now - t < 5000);
    if (times.length >= 8) return s.emit('note', 'একটু ধীরে লিখুন।');
    times.push(now);
    text = text.trim().slice(0, 500);
    if (!text) return;
    if (/https?:|www\.|\.(com|net|org|xyz)\b/i.test(text)) return s.emit('note', 'লিংক পাঠানো যাবে না।');
    s.partner.emit('msg', text);
    s.emit('sent', text);
  });

  s.on('report', () => {
    if (!s.partner) return;
    const bad = ipOf(s.partner);
    const set = reports.get(bad) || new Set();
    reports.set(bad, set.add(ip));
    if (set.size >= 3) {
      banned.set(bad, Date.now() + 24 * 3600 * 1000);
      reports.delete(bad);
    }
    leave(s);
    s.emit('note', 'রিপোর্ট করা হয়েছে।');
  });

  s.on('stop', () => leave(s));
  s.on('disconnect', () => leave(s));
});

server.listen(process.env.PORT || 3000, () => console.log('http://localhost:3000'));
