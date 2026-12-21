let friends = [];
try { friends = JSON.parse(localStorage.getItem('friends')) || []; } catch {}
function makeButton(text, action, parent) {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = action;
  parent.append(b);
  return b;
}
makeButton('➕ বন্ধু', () => socket.emit('friend'), document.querySelector('.top'));
const box = document.createElement('div');
box.style.cssText = 'display:grid;gap:8px';
$('start').append(box);
const save = () => localStorage.setItem('friends', JSON.stringify(friends));
function render() {
  box.textContent = '';
  friends.forEach((f, i) => {
    const row = document.createElement('div');
    row.className = 'row';
    box.append(row);
    makeButton('👤 ' + f.name, () => {
      if (!$('age').checked) return alert('আগে টিক দিন।');
      show(true);
      $('log').textContent = '';
      socket.emit('callFriend', { key: f.key, gender: $('gender').value });
    }, row).style.flex = 1;
    makeButton('✕', () => {
      if (!confirm('বন্ধু মুছবেন?')) return;
      friends.splice(i, 1); save(); render();
    }, row);
  });
}
socket.on('friendAdded', key => {
  const name = (prompt('বন্ধুর একটা নাম দিন') || 'বন্ধু').slice(0, 20);
  friends.push({ key, name });
  save(); render();
  add('বন্ধু সেভ হয়েছে।', 'info');
});
render();
