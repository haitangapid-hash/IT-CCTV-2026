const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const QRCode = require("qrcode");
const Database = require("better-sqlite3");
const crypto = require("crypto");
const path = require("path");

const app = express();
const db = new Database("it-cctv-2026.sqlite");
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || "development-only-change-me";
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/api/login", rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 }));

db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','checkin')),
 active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS event (
 id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL, event_date TEXT DEFAULT '',
 venue TEXT DEFAULT '', details TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS winners (
 id INTEGER PRIMARY KEY AUTOINCREMENT, guest_id INTEGER UNIQUE NOT NULL, drawn_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, drawn_by INTEGER,
 FOREIGN KEY(guest_id) REFERENCES guests(id), FOREIGN KEY(drawn_by) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS guests (
 id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL,
 name TEXT NOT NULL, phone TEXT DEFAULT '', email TEXT DEFAULT '',
 group_type TEXT NOT NULL CHECK(group_type IN ('sponsor_guest','paid_local')),
 note TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 checked_in_at TEXT, checked_in_by INTEGER,
 FOREIGN KEY(checked_in_by) REFERENCES users(id)
);
`);
const envAdmin = process.env.ADMIN_USERNAME || "admin";
const envPass = process.env.ADMIN_PASSWORD || "ChangeThisPassword123!";
if (!db.prepare("SELECT id FROM users WHERE username=?").get(envAdmin)) {
  db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,?)")
    .run(envAdmin, bcrypt.hashSync(envPass, 12), "admin");
}
if (!db.prepare("SELECT id FROM event WHERE id=1").get()) {
  db.prepare("INSERT INTO event(id,name) VALUES(1,?)").run(process.env.EVENT_NAME || "IT-CCTV 2026");
}
const auth = (roles=[]) => (req,res,next) => {
  try {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const payload = jwt.verify(token, SECRET);
    const user = db.prepare("SELECT id,username,role,active FROM users WHERE id=?").get(payload.id);
    if (!user || !user.active || (roles.length && !roles.includes(user.role))) return res.status(403).json({error:"Không có quyền truy cập"});
    req.user = user; next();
  } catch { res.status(401).json({error:"Phiên đăng nhập không hợp lệ"}); }
};
const admin = auth(["admin"]);
const staff = auth(["admin","checkin"]);
const makeCode = () => "IT26-" + crypto.randomBytes(9).toString("hex").toUpperCase();

app.post("/api/login", (req,res) => {
  const {username,password} = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE username=? AND active=1").get(username || "");
  if (!u || !bcrypt.compareSync(password || "", u.password_hash)) return res.status(401).json({error:"Sai tài khoản hoặc mật khẩu"});
  res.json({token:jwt.sign({id:u.id}, SECRET, {expiresIn:"12h"}), user:{id:u.id,username:u.username,role:u.role}});
});
app.get("/api/me", staff, (req,res)=>res.json({user:req.user}));
app.get("/api/event", staff, (req,res)=>res.json(db.prepare("SELECT * FROM event WHERE id=1").get()));
app.put("/api/event", admin, (req,res)=>{
  const {name,event_date,venue,details}=req.body || {};
  if (!name?.trim()) return res.status(400).json({error:"Tên sự kiện không được để trống"});
  db.prepare("UPDATE event SET name=?,event_date=?,venue=?,details=? WHERE id=1")
    .run(name.trim(),event_date||"",venue||"",details||"");
  res.json({ok:true});
});
app.get("/api/guests", staff, (req,res)=>{
  const q = (req.query.q || "").trim();
  const rows = q
    ? db.prepare("SELECT * FROM guests WHERE name LIKE ? OR phone LIKE ? OR code LIKE ? ORDER BY id DESC").all(`%${q}%`,`%${q}%`,`%${q}%`)
    : db.prepare("SELECT * FROM guests ORDER BY id DESC").all();
  res.json(rows);
});
app.post("/api/guests", admin, (req,res)=>{
  const {name,phone,email,group_type,note}=req.body || {};
  if (!name?.trim() || !["sponsor_guest","paid_local"].includes(group_type)) return res.status(400).json({error:"Vui lòng nhập tên và phân loại khách hợp lệ"});
  const code=makeCode();
  const info=db.prepare("INSERT INTO guests(code,name,phone,email,group_type,note) VALUES(?,?,?,?,?,?)")
    .run(code,name.trim(),phone||"",email||"",group_type,note||"");
  res.status(201).json(db.prepare("SELECT * FROM guests WHERE id=?").get(info.lastInsertRowid));
});
app.post("/api/guests/import", admin, (req,res)=>{
  const rows=req.body.rows;
  if (!Array.isArray(rows) || rows.length>2000) return res.status(400).json({error:"Danh sách không hợp lệ (tối đa 2.000 dòng/lần)"});
  const insert=db.prepare("INSERT INTO guests(code,name,phone,email,group_type,note) VALUES(?,?,?,?,?,?)");
  const tx=db.transaction(items=>{
    let count=0;
    for (const r of items) {
      if (!r.name?.trim() || !["sponsor_guest","paid_local"].includes(r.group_type)) continue;
      insert.run(makeCode(),r.name.trim(),r.phone||"",r.email||"",r.group_type,r.note||""); count++;
    }
    return count;
  });
  res.json({imported:tx(rows)});
});
app.get("/api/guests/:id/qr", staff, async (req,res)=>{
  const g=db.prepare("SELECT * FROM guests WHERE id=?").get(req.params.id);
  if (!g) return res.status(404).json({error:"Không tìm thấy khách"});
  const data=await QRCode.toDataURL(g.code,{width:420,margin:2,errorCorrectionLevel:"M"});
  res.json({code:g.code,dataUrl:data});
});
app.post("/api/checkin", staff, (req,res)=>{
  const code=(req.body.code||"").trim().toUpperCase();
  if (!code) return res.status(400).json({status:"invalid",message:"Mã QR trống"});
  const g=db.prepare("SELECT * FROM guests WHERE code=?").get(code);
  if (!g) return res.status(404).json({status:"invalid",message:"QR không hợp lệ hoặc không tồn tại"});
  if (g.checked_in_at) return res.status(409).json({status:"duplicate",message:"Mã đã được sử dụng",guest:g});
  const result=db.prepare("UPDATE guests SET checked_in_at=CURRENT_TIMESTAMP, checked_in_by=? WHERE id=? AND checked_in_at IS NULL").run(req.user.id,g.id);
  if (!result.changes) return res.status(409).json({status:"duplicate",message:"Khách đã check-in ở thiết bị khác",guest:db.prepare("SELECT * FROM guests WHERE id=?").get(g.id)});
  res.json({status:"success",message:"Check-in thành công",guest:db.prepare("SELECT * FROM guests WHERE id=?").get(g.id)});
});
app.get("/api/stats", staff, (req,res)=>{
  res.json(db.prepare(`
    SELECT COUNT(*) total,
    SUM(CASE WHEN checked_in_at IS NOT NULL THEN 1 ELSE 0 END) checked_in,
    SUM(CASE WHEN checked_in_at IS NULL THEN 1 ELSE 0 END) not_checked,
    SUM(CASE WHEN group_type='sponsor_guest' THEN 1 ELSE 0 END) sponsor_guest,
    SUM(CASE WHEN group_type='paid_local' THEN 1 ELSE 0 END) paid_local,
    SUM(CASE WHEN group_type='paid_local' AND checked_in_at IS NOT NULL THEN 1 ELSE 0 END) draw_eligible,
    SUM(CASE WHEN group_type='paid_local' AND checked_in_at IS NOT NULL THEN 1 ELSE 0 END) paid_arrived,
    SUM(CASE WHEN group_type='sponsor_guest' AND checked_in_at IS NOT NULL THEN 1 ELSE 0 END) sponsor_arrived
    FROM guests`).get());
});
app.get("/api/draw-list", admin, (req,res)=>{
  res.json(db.prepare("SELECT g.id,g.code,g.name,g.phone,g.email,g.checked_in_at FROM guests g LEFT JOIN winners w ON w.guest_id=g.id WHERE g.group_type='paid_local' AND g.checked_in_at IS NOT NULL AND w.id IS NULL ORDER BY g.name").all());
});
app.post("/api/draw", admin, (req,res)=>{
  const eligible=db.prepare("SELECT g.id,g.code,g.name,g.phone FROM guests g LEFT JOIN winners w ON w.guest_id=g.id WHERE g.group_type='paid_local' AND g.checked_in_at IS NOT NULL AND w.id IS NULL").all();
  if (!eligible.length) return res.status(409).json({error:"Không còn khách đủ điều kiện chưa trúng thưởng"});
  const winner=eligible[crypto.randomInt(eligible.length)];
  db.prepare("INSERT INTO winners(guest_id,drawn_by) VALUES(?,?)").run(winner.id,req.user.id);
  res.json({winner,remaining:eligible.length-1});
});
app.get("/api/winners", admin, (req,res)=>{
  res.json(db.prepare("SELECT g.code,g.name,g.phone,w.drawn_at,u.username AS drawn_by FROM winners w JOIN guests g ON g.id=w.guest_id LEFT JOIN users u ON u.id=w.drawn_by ORDER BY w.id DESC").all());
});
app.get("/api/export/:kind", admin, (req,res)=>{
  const kind=req.params.kind;
  let rows;
  if (kind==="draw") rows=db.prepare("SELECT code,name,phone,email,checked_in_at FROM guests WHERE group_type='paid_local' AND checked_in_at IS NOT NULL ORDER BY name").all();
  if (kind==="winners") rows=db.prepare("SELECT g.code,g.name,g.phone,w.drawn_at,u.username AS drawn_by FROM winners w JOIN guests g ON g.id=w.guest_id LEFT JOIN users u ON u.id=w.drawn_by ORDER BY w.id DESC").all();
  else rows=db.prepare("SELECT code,name,phone,email,group_type,note,checked_in_at FROM guests ORDER BY name").all();
  const cols=rows.length?Object.keys(rows[0]):["code","name","phone","email"];
  const csv=[cols.join(","),...rows.map(r=>cols.map(k=>`"${String(r[k]??"").replace(/"/g,'""')}"`).join(","))].join("\r\n");
  res.setHeader("Content-Type","text/csv; charset=utf-8");
  res.setHeader("Content-Disposition",`attachment; filename="${kind==="draw"?"danh-sach-quay-thuong":"danh-sach-khach"}-it-cctv-2026.csv"`);
  res.send("\uFEFF"+csv);
});
app.post("/api/users", admin, (req,res)=>{
  const {username,password,role}=req.body||{};
  if (!username?.trim() || !password || password.length<10 || !["admin","checkin"].includes(role)) return res.status(400).json({error:"Tên đăng nhập, mật khẩu từ 10 ký tự và quyền hợp lệ là bắt buộc"});
  try {
    const info=db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,?)").run(username.trim(),bcrypt.hashSync(password,12),role);
    res.status(201).json({id:info.lastInsertRowid,username:username.trim(),role});
  } catch {res.status(409).json({error:"Tên đăng nhập đã tồn tại"});}
});
app.get("/api/users", admin, (req,res)=>res.json(db.prepare("SELECT id,username,role,active FROM users ORDER BY id").all()));
app.listen(PORT,()=>console.log(`IT-CCTV 2026 running at http://localhost:${PORT}`));
