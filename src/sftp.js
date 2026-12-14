'use strict';
const fs = require('fs');
const path = require('path');
const ssh = require('./ssh');
const { tr } = require('./i18n');

const fsp = fs.promises;
const { posix } = path;

// 서버에 보내는 SFTP 요청을 하나씩 기록 창에 남긴다 (OpenSSH sftp 명령과 같은 이름으로 표시).
const owner = new WeakMap();
const VERB = { readdir: 'ls', fastGet: 'get', fastPut: 'put', unlink: 'rm' };
function describe(method, args, result) {
  const paths = args.filter((a) => typeof a === 'string');
  let text = `${VERB[method] || method} ${paths.join(' -> ')}`;
  if (method === 'realpath') text += ` = ${result}`;
  if (method === 'readdir') text += tr` (${result.length}개)`;
  return text;
}
const call = (obj, method, ...args) => new Promise((res, rej) => obj[method](...args, (e, r) => {
  const paneId = owner.get(obj);
  if (paneId) ssh.log(paneId, e ? tr`${describe(method, args, [])} -> 실패: ${e.message}` : describe(method, args, r));
  if (e) rej(e);
  else res(r);
}));

async function sftpOf(paneId) {
  const s = await ssh.getSftp(paneId);
  owner.set(s, paneId);
  return s;
}

// 서버가 돌려준 이름을 로컬 경로에 붙이기 전에 경로 탈출을 막는다.
const safeName = (n) => typeof n === 'string' && n !== '' && n !== '.' && n !== '..' && !n.includes('/') && !n.includes('\0');

let seq = 0;
function newJob(kind, label, notify) {
  const j = { id: ++seq, kind, label, file: '', done: 0, total: 0, count: 0, state: 'run', error: '' };
  let last = 0;
  const emit = (force) => {
    const now = Date.now();
    if (!force && now - last < 100) return;
    last = now;
    notify({ ...j });
  };
  emit(true);
  return {
    file(name, total) { j.file = name; j.total = total; j.done = 0; j.count++; emit(true); },
    step(done) { j.done = done; emit(false); },
    finish() { j.state = 'done'; j.done = j.total; emit(true); },
    fail(e) { j.state = 'error'; j.error = e.message || String(e); emit(true); },
  };
}

async function list(paneId, dir) {
  const s = await sftpOf(paneId);
  const real = await call(s, 'realpath', dir || '.');
  const items = await call(s, 'readdir', real);
  const entries = await Promise.all(items.filter((i) => safeName(i.filename)).map(async (i) => {
    const link = i.attrs.isSymbolicLink();
    let dirFlag = i.attrs.isDirectory();
    if (link) {
      try {
        dirFlag = (await call(s, 'stat', posix.join(real, i.filename))).isDirectory();
      } catch {}
    }
    return { name: i.filename, dir: dirFlag, link, size: i.attrs.size, mtime: i.attrs.mtime };
  }));
  entries.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
  return { path: real, entries };
}

async function uniqueLocal(p) {
  const { dir, name, ext } = path.parse(p);
  let cand = p;
  for (let i = 1; fs.existsSync(cand); i++) cand = path.join(dir, `${name} (${i})${ext}`);
  return cand;
}

function downFile(s, remote, local, size, job) {
  job.file(posix.basename(remote), size);
  return call(s, 'fastGet', remote, local, { step: (done) => job.step(done) });
}

async function downDir(s, rdir, ldir, job) {
  await fsp.mkdir(ldir, { recursive: true });
  for (const i of await call(s, 'readdir', rdir)) {
    if (!safeName(i.filename) || i.attrs.isSymbolicLink()) continue;
    const r = posix.join(rdir, i.filename);
    const l = path.join(ldir, i.filename);
    if (i.attrs.isDirectory()) await downDir(s, r, l, job);
    else if (i.attrs.isFile()) await downFile(s, r, l, i.attrs.size, job);
  }
}

async function download(paneId, remotePaths, localDir, notify) {
  const label = remotePaths.length === 1 ? posix.basename(remotePaths[0]) : tr`${remotePaths.length}개 항목`;
  const job = newJob('down', label, notify);
  try {
    const s = await sftpOf(paneId);
    for (const rp of remotePaths) {
      const name = posix.basename(rp);
      if (!safeName(name)) throw new Error(tr`잘못된 파일 이름: ${name}`);
      const target = await uniqueLocal(path.join(localDir, name));
      const st = await call(s, 'stat', rp);
      if (st.isDirectory()) await downDir(s, rp, target, job);
      else await downFile(s, rp, target, st.size, job);
    }
    job.finish();
  } catch (e) {
    job.fail(e);
  }
}

function upFile(s, local, remote, size, job) {
  job.file(path.basename(local), size);
  return call(s, 'fastPut', local, remote, { step: (done) => job.step(done) });
}

async function upDir(s, ldir, rdir, job) {
  await call(s, 'mkdir', rdir).catch(async (e) => {
    const st = await call(s, 'stat', rdir).catch(() => null);
    if (!st || !st.isDirectory()) throw e;
  });
  for (const d of await fsp.readdir(ldir, { withFileTypes: true })) {
    const l = path.join(ldir, d.name);
    const r = posix.join(rdir, d.name);
    if (d.isDirectory()) await upDir(s, l, r, job);
    else if (d.isFile()) await upFile(s, l, r, (await fsp.stat(l)).size, job);
  }
}

// confirmOverwrite(name) -> 'overwrite' | 'skip' | 'cancel'
async function upload(paneId, localPaths, remoteDir, notify, confirmOverwrite) {
  const label = localPaths.length === 1 ? path.basename(localPaths[0]) : tr`${localPaths.length}개 항목`;
  const job = newJob('up', label, notify);
  try {
    const s = await sftpOf(paneId);
    for (const lp of localPaths) {
      const rp = posix.join(remoteDir, path.basename(lp));
      const st = await fsp.stat(lp);
      const exists = await call(s, 'stat', rp).then(() => true, () => false);
      if (exists) {
        const answer = await confirmOverwrite(path.basename(lp));
        if (answer === 'cancel') break;
        if (answer === 'skip') continue;
      }
      if (st.isDirectory()) await upDir(s, lp, rp, job);
      else await upFile(s, lp, rp, st.size, job);
    }
    job.finish();
  } catch (e) {
    job.fail(e);
  }
}

// 파일 하나를 올리고 서버 쪽 절대 경로를 돌려준다 (작업). 같은 이름이 있으면 덮어쓴다.
async function put(paneId, localPath, remoteDir, notify) {
  const job = newJob('up', path.basename(localPath), notify);
  try {
    const s = await sftpOf(paneId);
    const st = await fsp.stat(localPath);
    if (!st.isFile()) throw new Error(tr`파일만 올릴 수 있습니다 (폴더는 안 됩니다)`);
    // SFTP 는 ~ 를 모른다. ~ 와 ~/... 는 홈 폴더 기준으로 바꾸고, 올리기 전에 폴더가 실제로 있는지 본다
    // (없는 폴더에 올리면 서버가 "No such file" 이라고만 답해 무엇이 없는지 알 수 없다).
    const want = remoteDir || '.';
    const rel = want === '~' ? '.' : want.startsWith('~/') ? want.slice(2) || '.' : want;
    let dir;
    try {
      dir = await call(s, 'realpath', rel);
      if (!(await call(s, 'stat', dir)).isDirectory()) throw new Error('not a directory');
    } catch {
      throw new Error(tr`올릴 폴더가 서버에 없습니다: ${want} (접속한 서버에 먼저 만들거나, 작업 편집에서 폴더를 고치세요)`);
    }
    const remote = posix.join(dir, path.basename(localPath));
    try {
      await upFile(s, localPath, remote, st.size, job);
    } catch (e) {
      throw new Error(tr`파일을 올리지 못했습니다 (${remote}): ${e.message}`);
    }
    job.finish();
    return remote;
  } catch (e) {
    job.fail(e);
    throw e;
  }
}

async function mkdir(paneId, p) {
  await call(await sftpOf(paneId), 'mkdir', p);
}

async function rename(paneId, from, to) {
  await call(await sftpOf(paneId), 'rename', from, to);
}

async function rmDir(s, dir) {
  for (const i of await call(s, 'readdir', dir)) {
    if (!safeName(i.filename)) continue;
    const p = posix.join(dir, i.filename);
    if (i.attrs.isDirectory()) await rmDir(s, p);
    else await call(s, 'unlink', p);
  }
  await call(s, 'rmdir', dir);
}

async function remove(paneId, paths) {
  const s = await sftpOf(paneId);
  for (const p of paths) {
    if (!p || posix.normalize(p) === '/') throw new Error(tr`이 경로는 삭제할 수 없습니다`);
    const st = await call(s, 'lstat', p);
    if (st.isDirectory()) await rmDir(s, p);
    else await call(s, 'unlink', p);
  }
}

module.exports = { list, download, upload, put, mkdir, rename, remove };
