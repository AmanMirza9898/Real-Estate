# Pending Works – Naksha3D

Jo kaam abhi baaki hai, priority ke hisaab se. Kaam ho jaaye toh `[ ]` ko `[x]` kar dena.

---

## ⚠️ Sabse pehle (zaroori)

- [ ] **Git backup** – project abhi git repository nahi hai. `git init` karke GitHub pe **private** repo mein push karna, taaki koi galti ho toh purana version wapas aa sake.
- [ ] **Browser mein sab features check karna** – ye cheezein code se bani hain par screen pe dekh ke verify nahi hui:
  - [ ] Realistic mode mein har 3D model sahi taraf munh karke dikh raha hai (sofa, chair, armchair, coffee table, bookshelf)
  - [ ] Lighting / AO / shadows ka brightness theek hai, ceiling fan sahi ghoom raha hai
  - [ ] Auto Tour har room mein doors se ho ke jaata hai
  - [ ] Furniture auto-placement (room choose karne pe khaali jagah pe set hona)
  - [ ] Lag fix ke baad FPS theek hai (desktop + phone dono pe)

---

## 🥇 Priority 1 – Sabse zyada farak daalne wale

### 1. Share link (client ko link bhejna) – backend chahiye
- [ ] Supabase account banana (database + login + storage)
- [ ] Plan cloud mein save karna + view-only link banana
- [ ] **Client view mode** – sirf 3D tour, rooms aur Auto Tour; edit wale buttons hidden
- [ ] Client view mein broker ka **"WhatsApp karein" / "Call karein"** button
- [ ] Supabase free project 1 hafte inactivity pe "pause" hota hai → ping (cron) ka intezaam ya paid plan
- [ ] 3D assets Supabase se **serve nahi karne** (5 GB egress jaldi khatam hoga) – static hosting se hi aayenge

### 2. Auto Tour ka video export (MP4)
- [ ] Ek button se Auto Tour record ho ke 30–60 sec video bane
- [ ] Vertical (9:16) option – Instagram Reels / WhatsApp Status ke liye
- [ ] Video pe property ka naam, price, broker contact ka overlay

### 3. Phone pe tez load
- [ ] Models ko **Draco** se compress karna, textures ko **KTX2** mein (~28 MB → ~5 MB target)
- [ ] Loading progress bar ("3D load ho raha hai… 60%")
- [ ] Phone ghuma ke dekhne wala **gyroscope** mode (walkthrough mein)

---

## 🥈 Priority 2 – Product ko pakka karne wale

### 4. Naksha detection ki accuracy
- [ ] 5–10 asli naksha images pe test karna aur galtiyan note karna
- [ ] Detection sudhaarna (walls, doors, room labels)
- [ ] 2D editor mein galti jaldi theek karne ke tools
- [ ] OCR ki language file (~10 MB) abhi jsDelivr CDN se aati hai → `public/` mein rakhna (offline / bharosemand)

### 5. Bache hue furniture ke asli 3D models
Poly Haven pe free nahi mile; doosre source (jaise Sketchfab) se lene honge – **har model ka license alag check karna**.
- [ ] Modern double bed / single bed
- [ ] Wardrobe
- [ ] L-shaped sofa
- [ ] Kitchen counter, hob, chimney, fridge
- [ ] Toilet (WC), wash basin, shower
- [ ] Washing machine
- [ ] TV unit + flat TV, dressing table, study desk, mandir, shoe rack, floor lamp
- [ ] Chair aur plant models ke halke (low-poly) versions – abhi chair 22k aur plant 70k triangles ke hain

### 6. Indian market ke liye khaas features
- [ ] **Vastu compass** – North direction set karna, har room ki disha dikhana
- [ ] **Din ka samay** – subah / dopahar / shaam ki dhoop (sun position slider)
- [ ] **Property details** panel – price, carpet / super built-up area, floor, parking, amenities
- [ ] **Hindi** interface (language switch)

### 7. Measurements
- [ ] 3D mein tape measure – kisi bhi deewar / jagah ki lambai naapna
- [ ] Room ka size (L × W) 3D labels mein dikhana

---

## 🥉 Priority 3 – Baad mein

- [ ] Duplex / multiple floors (seedhi ke saath)
- [ ] Broker ka logo aur branding (colors, naam)
- [ ] PDF brochure export (screenshots + plan + details)
- [ ] Leads – client "Interested" dabaye toh naam + number broker ke paas aaye
- [ ] Analytics – kisne kab aur kitni der tour dekha
- [ ] Multiple brokers / team accounts, subscription / pricing

---

## 🛠️ Chhoti kamiyan jo abhi app mein hain

- [ ] Furniture ka **size aur color** badalne ka option nahi hai
- [ ] Walkthrough mein **furniture ke aar-paar** chal sakte hain (sirf deewar aur band door rokte hain)
- [ ] Rooms ko **rectangle** maana jaata hai – L-shaped room mein auto-placement / paint "whole room" thoda galat ho sakta hai
- [ ] Wall paint sirf color hai – **wallpaper / texture** (brick, wood panel) ka option nahi
- [ ] **Floor tile / flooring** khud chunne ka option nahi (abhi room type ke hisaab se fixed)
- [ ] Raat ka mode / lights on-off nahi hai
- [ ] Wall split / editor operations ke baad wall paint reset ho sakta hai (check karna)

---

## 💰 Hosting & cost ke notes

- **Vercel free (Hobby) plan commercial use ke liye allowed nahi** → business ke liye Pro plan, ya **Cloudflare Pages** (free, bandwidth ki limit nahi likhi; commercial terms ek baar padh lena)
- **Supabase free:** 500 MB database, 1 GB storage, 5 GB egress/month, 2 projects – plans ke data ke liye kaafi
- Bade uploads ke liye **Cloudflare R2** (10 GB free, download ka charge nahi)
- Apna domain (optional) – saal ka chhota kharcha
- Pricing badalti rehti hai – signup se pehle official pricing page check karna

---

## ✅ Ho chuke kaam (reference ke liye)

- Door open/close + lock/unlock (closed/locked door se guzar nahi sakte)
- Wall painting – ek wall ya poora room, preview, eraser, undo
- Phone pe same Wi-Fi se dekhna (`http://<PC-IP>:3000`)
- Furniture drag / rotate / copy / delete + 30 items ka catalog
- Furniture add karne pe room poochhna + khaali jagah pe auto-placement
- Auto Tour – har room doors se ho ke, speed 0.5×–3×, pause/stop
- Realistic mode – AO, reflections, skirting, ceiling lights, sky; Realistic/Fast toggle
- Poly Haven (CC0) assets – HDRI, photo textures, 9 3D models, ceiling fan
- Performance fixes (shadows, adaptive resolution, lights, raycasting, drag)
