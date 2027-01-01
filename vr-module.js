// Standalone readable reference of the WebXR module
    const vr = (() => {
      const getBtn = () => document.getElementById("vrBtn");
      const getToast = () => document.getElementById("vrToast");
      const state = {
        active: false,
        session: null,
        refSpace: null,
        frame: null,
        xrTarget: null,
        renderedThisTick: false,
        lastErr: "",
        steer: 0,
        throttle: 0,
        brake: 0,
        handbrake: 0,
        wheelAngle: 0,
        maxLock: 3.14, // 180 deg each way for natural 1:1 VR steering feel
        offset: V(0, 0, 0),
        lastHead: V(0, 0, 0),
        hasHead: false,
        lastTime: performance.now(),
        prevButtons: { left: [], right: [] },
        grab: {
          left: { on: false, theta: 0, rimAngle: 0 },
          right: { on: false, theta: 0, rimAngle: 0 }
        },
        hands: {
          left: { valid: false, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, grip: 0, trigger: 0 },
          right: { valid: false, x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, grip: 0, trigger: 0 }
        },
        hbGrab: { on: false, startY: 0, pull: 0 },
        shiftGrab: { on: false, startZ: 0, shifted: false },
        radioCool: 0,
        radioMsg: "",
        radioTouched: false,
        pauseTouched: false,
        crashCooldown: 0,
        yHold: 0,
        handCalib: { ox: 0.0, oy: 0.02, oz: 0.03, rx: -0.78, ry: 0.0, rz: 0.0 },
        worldRig: new T.Group(),
        seatRig: new T.Group(),
        origWcParent: null,
        origCamParent: null,
        handMeshes: {},
        guideRing: null,
        cabinLights: [],
        radioPanel: null,
        radioBtns: [],
        radioLcdCtx: null,
        radioLcdTex: null,
        playlist: [],
        trackNames: [],
        trackIdx: 0,
        audioEl: null,
        hudMesh: null,
        hudCtx: null,
        hudTex: null,
        hudTimer: 0,
        fpsCount: 0,
        fpsVal: 0,
        vrFrameCount: 0,
        lastStreamSeg: null,
        pausePanel: null,
        pauseBtns: [],
        pauseCool: 0,
        pauseSel: 0,
        pauseStickCool: 0,
        pauseTrigPrev: { left: false, right: false },
        carKind: "e34",
        carSelectOpen: false,
        carSelectStickCool: 0,
        carSelectPanel: null,
        carSelectCtx: null,
        carSelectTex: null,
        sorentoRoot: null,
        sorentoWheel: null,
        sorentoShifter: null,
        sorentoHandbrake: null,
        sorentoClusterBg: null,
        sorentoClusterCtx: null,
        sorentoClusterTex: null,
        sorentoClusterTimer: 0,
        sorentoLoading: false,
        sorentoReady: false,
        e34HiddenParts: [],
        garageOpen: false,
        garageScene: null,
        garageRig: new T.Group(),
        garageCam: new T.PerspectiveCamera(65, 1.6, 0.05, 80),
        garageRoot: null,
        garageLoading: false,
        garageReady: false,
        garageKiosk: null,
        garageBoardCtx: null,
        garageBoardTex: null,
        garageBtns: [],
        garageHover: -1,
        garageCool: 0,
        garageLasers: { left: null, right: null },
        garageDots: { left: null, right: null },
        garageHands: { left: null, right: null },
        garageTrigPrev: { left: false, right: false },
        garageRaycaster: new T.Raycaster(),
        hooks: null
      };
      const wheelCenter = V(driverAxisX, 0.84, -0.485);
      const wheelRadius = 0.178;
      const wheelTilt = new T.Quaternion().setFromEuler(new T.Euler(-0.35, 0, 0));
      const invWheelTilt = wheelTilt.clone().invert();
      const tmpV = V(), tmpLocal = V(), tmpBase = V(), tmpBtn = V();
      let toastTimer = null;

      function say(msg, ms = 4200) {
        const toast = getToast();
        if (!toast) return;
        toast.textContent = msg;
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove("show"), ms);
      }

      function wrapPi(a) {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
      }

      function pulse(src, strength = 0.3, ms = 35) {
        try {
          const act = src?.gamepad?.hapticActuators?.[0];
          if (act?.pulse) act.pulse(strength, ms);
        } catch {}
      }

      async function loadMiniGLB(url) {
        const res = await fetch(url);
        if (!res.ok) throw new Error("GLB HTTP " + res.status);
        const buf = await res.arrayBuffer();
        const dv = new DataView(buf);
        if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("Invalid GLB magic");
        let off = 12;
        const jsonLen = dv.getUint32(off, true); off += 8;
        const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off, jsonLen)));
        off += jsonLen;
        const binLen = off < buf.byteLength ? dv.getUint32(off, true) : 0; off += 8;
        const bin = binLen > 0 ? buf.slice(off, off + binLen) : new ArrayBuffer(0);
        const bvArr = (i) => {
          const bv = gltf.bufferViews[i];
          return new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength);
        };
        const getAcc = (i) => {
          const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView];
          const bOff = (bv.byteOffset || 0) + (a.byteOffset || 0);
          const nComp = a.type === "SCALAR" ? 1 : a.type === "VEC2" ? 2 : a.type === "VEC3" ? 3 : 4;
          const cnt = a.count * nComp;
          if (a.componentType === 5126) return { arr: new Float32Array(bin, bOff, cnt), nComp };
          if (a.componentType === 5123) return { arr: new Uint16Array(bin, bOff, cnt), nComp };
          if (a.componentType === 5125) return { arr: new Uint32Array(bin, bOff, cnt), nComp };
          return { arr: new Float32Array(bin, bOff, cnt), nComp };
        };
        // Decode embedded PNG images once
        const texCache = {};
        const loadTex = async (tIdx, isSRGB) => {
          if (tIdx == null) return null;
          const key = tIdx + (isSRGB ? "s" : "l");
          if (texCache[key]) return texCache[key];
          const td = gltf.textures[tIdx];
          const imgDef = gltf.images[td.source];
          const blob = new Blob([bvArr(imgDef.bufferView)], { type: imgDef.mimeType || "image/png" });
          const bmp = await createImageBitmap(blob);
          const tex = new T.Texture(bmp);
          tex.flipY = false;
          tex.wrapS = tex.wrapT = T.RepeatWrapping;
          tex.colorSpace = isSRGB ? T.SRGBColorSpace : T.NoColorSpace;
          const tr = td.extensions?.KHR_texture_transform || null;
          tex.needsUpdate = true;
          texCache[key] = tex;
          return tex;
        };
        const mats = [];
        for (const md of (gltf.materials || [])) {
          const pbr = md.pbrMetallicRoughness || {};
          const m = new T.MeshStandardMaterial({
            color: pbr.baseColorFactor ? new T.Color(pbr.baseColorFactor[0], pbr.baseColorFactor[1], pbr.baseColorFactor[2]) : new T.Color(1, 1, 1),
            metalness: pbr.metallicFactor ?? 0,
            roughness: pbr.roughnessFactor ?? 0.65,
            transparent: md.alphaMode === "BLEND" || (pbr.baseColorFactor?.[3] ?? 1) < 0.99 || !!md.extensions?.KHR_materials_transmission,
            opacity: md.extensions?.KHR_materials_transmission ? 0.18 : (pbr.baseColorFactor?.[3] ?? 1),
            side: md.doubleSided ? T.DoubleSide : T.FrontSide
          });
          if (pbr.baseColorTexture) {
            m.map = await loadTex(pbr.baseColorTexture.index, true);
            const tr = pbr.baseColorTexture.extensions?.KHR_texture_transform;
            if (tr?.scale && m.map) m.map.repeat.set(tr.scale[0], tr.scale[1]);
          }
          if (md.normalTexture) {
            m.normalMap = await loadTex(md.normalTexture.index, false);
            if (md.normalTexture.scale != null) m.normalScale.set(md.normalTexture.scale, md.normalTexture.scale);
          }
          if (pbr.metallicRoughnessTexture) {
            m.roughnessMap = await loadTex(pbr.metallicRoughnessTexture.index, false);
          }
          if (md.emissiveTexture) {
            m.emissive = new T.Color(1, 1, 1);
            m.emissiveMap = await loadTex(md.emissiveTexture.index, true);
            m.emissiveIntensity = md.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1.0;
          }
          mats.push(m);
        }
        const buildMesh = (mi) => {
          const md = gltf.meshes[mi];
          const grp = new T.Group();
          for (const pr of md.primitives) {
            const g = new T.BufferGeometry();
            if (pr.attributes.POSITION != null) { const a = getAcc(pr.attributes.POSITION); g.setAttribute("position", new T.BufferAttribute(a.arr, a.nComp)); }
            if (pr.attributes.NORMAL != null) { const a = getAcc(pr.attributes.NORMAL); g.setAttribute("normal", new T.BufferAttribute(a.arr, a.nComp)); }
            if (pr.attributes.TEXCOORD_0 != null) { const a = getAcc(pr.attributes.TEXCOORD_0); g.setAttribute("uv", new T.BufferAttribute(a.arr, a.nComp)); }
            if (pr.indices != null) { const a = getAcc(pr.indices); g.setIndex(new T.BufferAttribute(a.arr, 1)); }
            if (!g.attributes.normal) g.computeVertexNormals();
            const mat = pr.material != null ? mats[pr.material] : new T.MeshStandardMaterial({ color: 0x333333 });
            const mesh = new T.Mesh(g, mat);
            mesh.frustumCulled = false;
            grp.add(mesh);
          }
          return grp;
        };
        const objs = (gltf.nodes || []).map((nd) => {
          const o = nd.mesh != null ? buildMesh(nd.mesh) : new T.Group();
          o.name = nd.name || "";
          if (nd.translation) o.position.set(nd.translation[0], nd.translation[1], nd.translation[2]);
          if (nd.rotation) o.quaternion.set(nd.rotation[0], nd.rotation[1], nd.rotation[2], nd.rotation[3]);
          if (nd.scale) o.scale.set(nd.scale[0], nd.scale[1], nd.scale[2]);
          return o;
        });
        for (let i = 0; i < objs.length; i++) {
          const kids = gltf.nodes[i].children || [];
          for (const k of kids) objs[i].add(objs[k]);
        }
        const root = new T.Group();
        const sc = gltf.scenes[gltf.scene || 0];
        for (const ni of sc.nodes) root.add(objs[ni]);
        return { root, byName: Object.fromEntries(objs.filter(o => o.name).map(o => [o.name, o])) };
      }

      async function ensureSorentoLoaded() {
        if (state.sorentoReady || state.sorentoLoading) return;
        state.sorentoLoading = true;
        try {
          const glb = await loadMiniGLB("./sorento/sorento_2005.glb");
          glb.root.position.set(driverAxisX, 0.005, -0.045);
          state.sorentoRoot = glb.root;
          state.sorentoWheel = glb.byName["Wheel_Pivot"] || null;
          state.sorentoShifter = glb.byName["Shifter_Pivot"] || null;
          state.sorentoHandbrake = glb.byName["Handbrake_Pivot"] || null;
          // Live Kia Sorento 2005 instrument cluster (real working RPM + KM/H needles!)
          const dialNode = glb.byName["Cluster_DialFace"];
          if (dialNode) {
            const cW = 1024, cH = 512;
            const bgCv = document.createElement("canvas");
            bgCv.width = cW; bgCv.height = cH;
            const bx = bgCv.getContext("2d");
            bx.fillStyle = "#0b0d11";
            bx.fillRect(0, 0, cW, cH);
            const drawDial = (cx, cy, r, a0, a1, steps, labels, redFrom, title) => {
              bx.beginPath(); bx.arc(cx, cy, r, 0, Math.PI * 2);
              bx.fillStyle = "#101318"; bx.fill();
              bx.lineWidth = 3; bx.strokeStyle = "#48505c"; bx.stroke();
              bx.beginPath(); bx.arc(cx, cy, r - 10, 0, Math.PI * 2);
              bx.fillStyle = "#0c0e12"; bx.fill();
              const span = a1 - a0;
              const total = steps * 2;
              for (let i = 0; i <= total; i++) {
                const t = i / total;
                const ang = (a0 + span * t) * Math.PI / 180;
                const isMaj = (i % 2 === 0);
                const rIn = isMaj ? r - 30 : r - 20;
                const isRed = redFrom != null && t >= redFrom;
                bx.beginPath();
                bx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
                bx.lineTo(cx + Math.cos(ang) * (r - 12), cy + Math.sin(ang) * (r - 12));
                bx.strokeStyle = isRed ? "#eb3a30" : "#eef2f8";
                bx.lineWidth = isMaj ? 4 : 2;
                bx.stroke();
                if (isMaj) {
                  const rl = r - 50;
                  bx.fillStyle = isRed ? "#ff5a4e" : "#f0f2f6";
                  bx.font = `bold ${Math.round(r * 0.145)}px Arial, sans-serif`;
                  bx.textAlign = "center";
                  bx.textBaseline = "middle";
                  bx.fillText(labels[i / 2], cx + Math.cos(ang) * rl, cy + Math.sin(ang) * rl);
                }
              }
              bx.fillStyle = "#c8d0da";
              bx.font = `bold ${Math.round(r * 0.088)}px Arial, sans-serif`;
              bx.textAlign = "center";
              bx.textBaseline = "middle";
              bx.fillText(title, cx, cy - r * 0.24);
            };
            drawDial(240, 270, 145, 135, 405, 6, ["0", "1", "2", "3", "4", "5", "6"], 4.5 / 6, "x1000rpm");
            drawDial(512, 258, 180, 135, 405, 10, ["0", "20", "40", "60", "80", "100", "120", "140", "160", "180", "200"], null, "km/h");
            // Right dual dial: TEMP & FUEL
            const rcx = 784, rcy = 270;
            bx.beginPath(); bx.arc(rcx, rcy, 138, 0, Math.PI * 2);
            bx.fillStyle = "#101318"; bx.fill();
            bx.lineWidth = 3; bx.strokeStyle = "#48505c"; bx.stroke();
            bx.fillStyle = "#e8edf2"; bx.font = "bold 17px Arial, sans-serif"; bx.textAlign = "center"; bx.textBaseline = "middle";
            bx.fillText("C", rcx - 82, rcy - 36); bx.fillStyle = "#eb3e34"; bx.fillText("H", rcx + 82, rcy - 36);
            bx.fillStyle = "#b4bcc6"; bx.font = "13px Arial, sans-serif"; bx.fillText("TEMP", rcx, rcy - 58);
            bx.fillStyle = "#f2a230"; bx.font = "bold 17px Arial, sans-serif"; bx.fillText("E", rcx - 82, rcy + 40);
            bx.fillStyle = "#e8edf2"; bx.fillText("F", rcx + 82, rcy + 40);
            bx.fillStyle = "#b4bcc6"; bx.font = "13px Arial, sans-serif"; bx.fillText("FUEL", rcx, rcy + 62);
            for (let i = 0; i <= 8; i++) {
              const t = i / 8;
              const at = (205 + t * 130) * Math.PI / 180;
              bx.beginPath();
              bx.moveTo(rcx + Math.cos(at) * 92, rcy - 20 + Math.sin(at) * 66);
              bx.lineTo(rcx + Math.cos(at) * 114, rcy - 20 + Math.sin(at) * 82);
              bx.strokeStyle = t >= 0.85 ? "#eb3a30" : "#eef2f8"; bx.lineWidth = i % 4 === 0 ? 4 : 2; bx.stroke();
              const af = (155 - t * 130) * Math.PI / 180;
              bx.beginPath();
              bx.moveTo(rcx + Math.cos(af) * 92, rcy + 20 + Math.sin(af) * 66);
              bx.lineTo(rcx + Math.cos(af) * 114, rcy + 20 + Math.sin(af) * 82);
              bx.strokeStyle = t <= 0.14 ? "#f2a230" : "#eef2f8"; bx.lineWidth = i % 4 === 0 ? 4 : 2; bx.stroke();
            }
            const paintStaticNeedle = (cx, cy, deg, len) => {
              const a = deg * Math.PI / 180;
              bx.beginPath(); bx.moveTo(cx, cy); bx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
              bx.strokeStyle = "#ee3024"; bx.lineWidth = 5; bx.stroke();
              bx.beginPath(); bx.arc(cx, cy, 10, 0, Math.PI * 2);
              bx.fillStyle = "#181b20"; bx.fill(); bx.lineWidth = 2; bx.strokeStyle = "#626872"; bx.stroke();
            };
            paintStaticNeedle(rcx, rcy - 20, 270, 62);
            paintStaticNeedle(rcx, rcy + 20, 62, 62);
            state.sorentoClusterBg = bgCv;

            const liveCv = document.createElement("canvas");
            liveCv.width = cW; liveCv.height = cH;
            state.sorentoClusterCtx = liveCv.getContext("2d");
            const liveTex = new T.CanvasTexture(liveCv);
            liveTex.colorSpace = T.SRGBColorSpace;
            liveTex.flipY = false;
            liveTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);
            state.sorentoClusterTex = liveTex;
            dialNode.traverse((o) => {
              if (o.isMesh) {
                o.material = new T.MeshBasicMaterial({ map: liveTex });
              }
            });
            drawSorentoCluster(null);
          }
          glb.root.visible = (state.carKind === "sorento");
          if (state.active) room.add(glb.root);
          state.sorentoReady = true;
        } catch (err) {
          state.lastErr = "glb:" + (err?.message || err);
          console.error("Sorento GLB load failed:", err);
        } finally {
          state.sorentoLoading = false;
          drawCarSelector();
        }
      }

      function drawSorentoCluster(car) {
        const cx = state.sorentoClusterCtx, bg = state.sorentoClusterBg, tex = state.sorentoClusterTex;
        if (!cx || !bg || !tex) return;
        cx.drawImage(bg, 0, 0);
        const speedKmh = Math.max(0, Math.min(200, Math.abs(car?.speed || 0) * 3.6));
        let rpmVal = car?.rpm;
        if (!(rpmVal > 0)) rpmVal = 820 + (speedKmh > 1 ? Math.min(4800, speedKmh * 34) : 0);
        rpmVal = Math.max(0, Math.min(6000, rpmVal));

        // Digital amber LCD readout (gear + speed)
        cx.fillStyle = "#261c0c";
        cx.fillRect(457, 326, 110, 34);
        cx.strokeStyle = "#5a4a26";
        cx.lineWidth = 2;
        cx.strokeRect(457, 326, 110, 34);
        const gTxt = car?.gear < 0 ? "R" : (car?.gear > 0 ? String(car.gear) : "N");
        cx.fillStyle = "#ffb248";
        cx.font = "bold 20px monospace";
        cx.textAlign = "center";
        cx.textBaseline = "middle";
        cx.fillText(`${gTxt} · ${Math.round(speedKmh)}`, 512, 344);

        const drawNeedle = (x, y, deg, len) => {
          const a = deg * Math.PI / 180;
          cx.beginPath();
          cx.moveTo(x - Math.cos(a) * 18, y - Math.sin(a) * 18);
          cx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
          cx.strokeStyle = "#ff3526";
          cx.lineWidth = 6;
          cx.lineCap = "round";
          cx.stroke();
          cx.beginPath();
          cx.arc(x, y, 16, 0, Math.PI * 2);
          cx.fillStyle = "#181b20";
          cx.fill();
          cx.strokeStyle = "#707884";
          cx.lineWidth = 3;
          cx.stroke();
        };
        drawNeedle(240, 270, 135 + (rpmVal / 6000) * 270, 122);
        drawNeedle(512, 258, 135 + (speedKmh / 200) * 270, 152);
        tex.needsUpdate = true;
      }

      function applyCarChoice(kind) {
        state.carKind = kind;
        const isSorento = kind === "sorento";
        if (isSorento && !state.sorentoReady) ensureSorentoLoaded();
        // Collect ONLY E34 dash / wheel / gauges / shifter / handbrake — KEEP roof, doors, floor, windshield, wipers, mirrors, pine & gloves!
        if (state.e34HiddenParts.length === 0 && typeof cabin !== "undefined") {
          const keepWords = ["glove", "sleeve", "jacket", "arm", "wiper", "mirror", "fir", "roof", "headliner", "door", "pillar", "floor", "glass", "pane", "seat", "leg", "gasket", "header", "scuttle", "cowl"];
          const hideWords = ["dash", "wheel", "rim", "hub", "cluster", "dial", "gauge", "shift", "knob", "park", "handbrake", "brake", "pioneer", "radio", "stereo", "vent", "console", "column", "stalk", "speed", "tacho", "needle"];
          cabin.updateMatrixWorld(true);
          const _bb = new T.Box3(), _ctr = V(), _sz = V();
          for (const ch of cabin.children) {
            const nm = (ch.name || "").toLowerCase();
            let hasKeep = keepWords.some((w) => nm.includes(w));
            let hasHide = hideWords.some((w) => nm.includes(w));
            ch.traverse?.((o) => {
              const onm = (o.name || "").toLowerCase();
              if (keepWords.some((w) => onm.includes(w))) hasKeep = true;
              if (hideWords.some((w) => onm.includes(w))) hasHide = true;
            });
            if (hasKeep && !hasHide) continue;
            // If explicitly a dash/wheel/console/shifter/park part -> hide
            if (hasHide) {
              state.e34HiddenParts.push(ch);
              continue;
            }
            // Otherwise use bounding box: keep wide/tall shell parts (roof/floor/doors), hide compact front dash/console parts
            try {
              _bb.setFromObject(ch);
              if (!_bb.isEmpty()) {
                _bb.getCenter(_ctr);
                _bb.getSize(_sz);
                const isShell = _ctr.y > 1.16 || _ctr.y < 0.38 || _ctr.x < -0.52 || _ctr.x > 0.92 || _ctr.z > 0.25 || _sz.y > 0.85 || _sz.z > 1.15;
                if (!isShell && _ctr.z < -0.10 && _ctr.y > 0.42 && _ctr.y < 1.12) {
                  state.e34HiddenParts.push(ch);
                }
              }
            } catch {}
          }
        }
        for (const p of state.e34HiddenParts) p.visible = !isSorento;
        if (state.sorentoRoot) state.sorentoRoot.visible = isSorento;
        drawCarSelector();
      }

      function drawCarSelector() {}
      function ensureGarageScene() {}
      function drawGarageBoard() {}
      function drawRadioLcd() {
        const cx = state.radioLcdCtx;
        if (!cx || !state.radioLcdTex) return;
        cx.clearRect(0, 0, 512, 96);
        cx.fillStyle = "rgba(8, 16, 20, 0.94)";
        cx.fillRect(0, 0, 512, 96);
        cx.strokeStyle = "#ff7955";
        cx.lineWidth = 4;
        cx.strokeRect(2, 2, 508, 92);
        const total = state.trackNames.length;
        const isPlay = state.audioEl && !state.audioEl.paused && !state.audioEl.ended;
        cx.fillStyle = "#ffb574";
        cx.font = "bold 20px monospace";
        cx.textAlign = "left";
        cx.fillText(total ? `${isPlay ? "▶ PLAY" : "❚❚ PAUSE"}  ${state.trackIdx + 1}/${total}` : "PIONEER VR", 16, 30);
        cx.fillStyle = "#a8f5e2";
        cx.font = "bold 26px Arial, sans-serif";
        let title = total ? state.trackNames[state.trackIdx].replace(/\.[^/.]+$/, "") : "NO TRACKS IN music/";
        if (title.length > 30) title = title.slice(0, 29) + "…";
        cx.fillText(title, 16, 70);
        state.radioLcdTex.needsUpdate = true;
      }

      function setPlaylistTracks(urls, names) {
        if (!urls.length) return;
        state.playlist = urls;
        state.trackNames = names;
        state.trackIdx = 0;
        if (!state.audioEl) {
          const ae = document.createElement("audio");
          ae.preload = "auto";
          ae.volume = 0.55;
          ae.addEventListener("ended", () => { musicCmd("next"); });
          ae.addEventListener("play", drawRadioLcd);
          ae.addEventListener("pause", drawRadioLcd);
          state.audioEl = ae;
        }
        state.audioEl.src = state.playlist[0];
        drawRadioLcd();
      }

      async function loadLocalPlaylist() { drawRadioLcd(); }
      function musicCmd(cmd) {
        if (state.playlist.length && state.audioEl) {
          const n = state.playlist.length;
          if (cmd === "toggle") {
            if (state.audioEl.paused) state.audioEl.play().catch(() => {});
            else state.audioEl.pause();
          } else if (cmd === "next") {
            state.trackIdx = (state.trackIdx + 1) % n;
            state.audioEl.src = state.playlist[state.trackIdx];
            state.audioEl.play().catch(() => {});
          } else if (cmd === "prev") {
            state.trackIdx = (state.trackIdx - 1 + n) % n;
            state.audioEl.src = state.playlist[state.trackIdx];
            state.audioEl.play().catch(() => {});
          }
          drawRadioLcd();
          return true;
        }
        return !!window.pioneer?.vrCmd?.(cmd);
      }

      function ensureVisuals() {
        if (state.guideRing) return;
        // Soft VR cockpit fill lights so the real 3D knit gloves, arms, and steering wheel are clearly visible
        const hemi = new T.HemisphereLight(0x9bb8df, 0x2a241c, 0.95);
        const dashFill = new T.PointLight(0xffc996, 0.75, 2.4, 1.5);
        dashFill.position.set(driverAxisX + 0.08, 1.05, -0.38);
        state.cabinLights = [hemi, dashFill];

        // Tiny translucent in-VR telemetry strip mounted on top of the dash
        const hc = document.createElement("canvas");
        hc.width = 512; hc.height = 64;
        state.hudCtx = hc.getContext("2d");
        state.hudTex = new T.CanvasTexture(hc);
        state.hudMesh = new T.Mesh(
          new T.PlaneGeometry(0.38, 0.048),
          new T.MeshBasicMaterial({ map: state.hudTex, transparent: true, opacity: 0.88, depthTest: false })
        );
        state.hudMesh.position.set(driverAxisX, 1.09, -0.58);
        state.hudMesh.rotation.x = -0.14;
        state.hudMesh.renderOrder = 950;

        // Visible 3D Pioneer touch panel right on the center console!
        const rp = new T.Group();
        rp.position.set(0.30, 0.78, -0.58);
        rp.rotation.set(-0.22, -0.18, 0);
        const mkBtn = (x, label, color, w) => {
          const cv = document.createElement("canvas");
          cv.width = 128; cv.height = 128;
          const cx = cv.getContext("2d");
          cx.fillStyle = "rgba(14,17,22,0.92)";
          cx.fillRect(0, 0, 128, 128);
          cx.strokeStyle = color;
          cx.lineWidth = 6;
          cx.strokeRect(4, 4, 120, 120);
          cx.fillStyle = color;
          cx.font = "bold 62px Arial, sans-serif";
          cx.textAlign = "center";
          cx.textBaseline = "middle";
          cx.fillText(label, 64, 68);
          const tex = new T.CanvasTexture(cv);
          const m = new T.Mesh(
            new T.PlaneGeometry(w, w),
            new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.94, depthTest: false })
          );
          m.position.set(x, 0, 0.005);
          m.renderOrder = 960;
          return m;
        };
        const backPlate = new T.Mesh(
          new T.PlaneGeometry(0.19, 0.068),
          new T.MeshBasicMaterial({ color: 0x0b0e13, transparent: true, opacity: 0.85, depthTest: false })
        );
        backPlate.renderOrder = 959;
        const bPrev = mkBtn(-0.062, "◀", "#ffb574", 0.046);
        const bPlay = mkBtn(0.0, "⏯", "#ff7955", 0.056);
        const bNext = mkBtn(0.062, "▶", "#ffb574", 0.046);
        const lcdCv = document.createElement("canvas");
        lcdCv.width = 512; lcdCv.height = 96;
        state.radioLcdCtx = lcdCv.getContext("2d");
        state.radioLcdTex = new T.CanvasTexture(lcdCv);
        const lcdMesh = new T.Mesh(
          new T.PlaneGeometry(0.186, 0.036),
          new T.MeshBasicMaterial({ map: state.radioLcdTex, transparent: true, opacity: 0.96, depthTest: false })
        );
        lcdMesh.position.set(0, 0.054, 0.005);
        lcdMesh.renderOrder = 961;
        rp.add(backPlate, lcdMesh, bPrev, bPlay, bNext);
        state.radioPanel = rp;
        state.radioBtns = [bPrev, bPlay, bNext];
        drawRadioLcd();

        // Sleek 3D in-VR Pause Menu panel (stick to scroll, trigger to select!)
        const pp = new T.Group();
        pp.position.set(driverAxisX, 1.00, -0.44);
        pp.rotation.set(-0.08, 0, 0);
        const mkMenuBtn = (y, text, cmd) => {
          const cv = document.createElement("canvas");
          cv.width = 512; cv.height = 96;
          const tex = new T.CanvasTexture(cv);
          const m = new T.Mesh(
            new T.PlaneGeometry(0.34, 0.056),
            new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.97, depthTest: false })
          );
          m.position.set(0, y, 0.008);
          m.renderOrder = 980;
          m.userData = { cmd, cv, cx: cv.getContext("2d"), tex, label: text };
          return m;
        };
        const titleCv = document.createElement("canvas");
        titleCv.width = 512; titleCv.height = 72;
        const tcx = titleCv.getContext("2d");
        tcx.fillStyle = "rgba(10,12,17,0.95)";
        tcx.fillRect(0, 0, 512, 72);
        tcx.fillStyle = "#ffb574";
        tcx.font = "bold 32px Arial, sans-serif";
        tcx.textAlign = "center";
        tcx.textBaseline = "middle";
        tcx.fillText("−34° · ПАУЗА", 256, 26);
        tcx.fillStyle = "#9fb0c4";
        tcx.font = "18px Arial, sans-serif";
        tcx.fillText("Стик ↕ — выбор  ·  Курок — нажать", 256, 56);
        const titleMesh = new T.Mesh(
          new T.PlaneGeometry(0.35, 0.05),
          new T.MeshBasicMaterial({ map: new T.CanvasTexture(titleCv), transparent: true, opacity: 0.97, depthTest: false })
        );
        titleMesh.position.set(0, 0.200, 0.006);
        titleMesh.renderOrder = 979;
        const bgPlate = new T.Mesh(
          new T.PlaneGeometry(0.40, 0.50),
          new T.MeshBasicMaterial({ color: 0x090b10, transparent: true, opacity: 0.92, depthTest: false })
        );
        bgPlate.renderOrder = 978;
        const mbResume = mkMenuBtn(0.135, "ПРОДОЛЖИТЬ", "resume");
        const mbRestart = mkMenuBtn(0.072, "ЗАНОВО", "restart");
        const mbGear = mkMenuBtn(0.009, "КПП: AT / MT", "gearbox");
        const mbWipe = mkMenuBtn(-0.054, "ДВОРНИКИ", "wipe");
        const mbFire = mkMenuBtn(-0.117, "ТРАССА: ЛЕСНОЙ ПОЖАР", "switchTrack");
        const mbGarage = mkMenuBtn(-0.180, "АВТО: E34 / SORENTO", "carToggle");
        pp.add(bgPlate, titleMesh, mbResume, mbRestart, mbGear, mbWipe, mbFire, mbGarage);
        pp.visible = false;
        state.pausePanel = pp;
        state.pauseBtns = [mbResume, mbRestart, mbGear, mbWipe, mbFire, mbGarage];
        state.pauseSel = 0;
        const drawPauseMenu = () => {
          const isMan = !!state.hooks?.getManual?.();
          for (let i = 0; i < state.pauseBtns.length; i++) {
            const bm = state.pauseBtns[i];
            const ud = bm.userData;
            const sel = i === state.pauseSel;
            const cx = ud.cx;
            cx.clearRect(0, 0, 512, 96);
            cx.fillStyle = sel ? "#ffb574" : (ud.cmd === "garage" ? "rgba(42,24,22,0.95)" : "rgba(25,28,36,0.94)");
            cx.fillRect(0, 0, 512, 96);
            cx.strokeStyle = sel ? "#ffffff" : (ud.cmd === "garage" ? "#ff7b66" : "#ffb574");
            cx.lineWidth = sel ? 8 : 4;
            cx.strokeRect(4, 4, 504, 88);
            cx.fillStyle = sel ? "#1b1009" : "#f5f2ee";
            cx.font = "bold 36px Arial, sans-serif";
            cx.textAlign = "center";
            cx.textBaseline = "middle";
            let txt = ud.label;
            if (ud.cmd === "gearbox") txt = isMan ? "КПП: МЕХАНИКА (MT)" : "КПП: АВТОМАТ (AT)";
            if (ud.cmd === "carToggle") txt = state.carKind === "sorento" ? "АВТО: KIA SORENTO 05" : "АВТО: BMW E34";
            cx.fillText((sel ? "▸ " : "") + txt, 256, 50);
            ud.tex.needsUpdate = true;
            bm.scale.setScalar(sel ? 1.04 : 1.0);
          }
        };
        state.drawPauseMenu = drawPauseMenu;
        drawPauseMenu();

        // 3D Car Selector card (shown right on VR enter — flip with LEFT THUMBSTICK!)
        const scv = document.createElement("canvas");
        scv.width = 768; scv.height = 220;
        state.carSelectCtx = scv.getContext("2d");
        state.carSelectTex = new T.CanvasTexture(scv);
        const csp = new T.Mesh(
          new T.PlaneGeometry(0.56, 0.16),
          new T.MeshBasicMaterial({ map: state.carSelectTex, transparent: true, opacity: 0.96, depthTest: false })
        );
        csp.position.set(driverAxisX, 1.04, -0.45);
        csp.rotation.x = -0.08;
        csp.renderOrder = 990;
        csp.visible = false;
        state.carSelectPanel = csp;
        drawCarSelector();
        const ringGeo = new T.TorusGeometry(wheelRadius, 0.0045, 8, 48);
        const ringMat = new T.MeshBasicMaterial({
          color: 0xffb574,
          transparent: true,
          opacity: 0.14,
          depthTest: false
        });
        state.guideRing = new T.Mesh(ringGeo, ringMat);
        state.guideRing.position.copy(wheelCenter);
        state.guideRing.quaternion.copy(wheelTilt);
        state.guideRing.renderOrder = 999;

        for (const side of ["left", "right"]) {
          const g = new T.Group();
          const ball = new T.Mesh(
            new T.TorusGeometry(0.017, 0.0022, 6, 24),
            new T.MeshBasicMaterial({ color: 0xffb574, transparent: true, opacity: 0.38, depthTest: false })
          );
          ball.renderOrder = 1000;
          const halo = new T.Mesh(
            new T.TorusGeometry(0.028, 0.0018, 6, 24),
            new T.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.55, depthTest: false })
          );
          halo.renderOrder = 1000;
          g.add(ball, halo);
          g.userData = { ball, halo };
          g.visible = false;
          state.handMeshes[side] = g;
        }
      }

      function baseSeatPos(out) {
        return out.set(
          driverAxisX + driverCamera.x * 0.01 - state.offset.x,
          1.083 + driverCamera.y * 0.01 - state.offset.y,
          0.14 - driverCamera.forward * 0.01 - state.offset.z
        );
      }

      function recenter() {
        if (!state.hasHead) return;
        state.offset.copy(state.lastHead);
        say("Вид откалиброван по центру", 2000);
      }

      function poll(xrFrame) {
        const now = performance.now();
        const dt = Math.min(0.08, Math.max(0.001, (now - state.lastTime) * 0.001));
        state.lastTime = now;
        state.frame = xrFrame || null;

        if (!state.active || !state.session || !state.refSpace || !xrFrame) return;

        // Track head pose for seated recenter
        const viewer = xrFrame.getViewerPose(state.refSpace);
        if (viewer?.transform?.position) {
          const p = viewer.transform.position;
          state.lastHead.set(p.x, p.y, p.z);
          state.hasHead = true;
        }

        const seat = baseSeatPos(tmpBase);
        let throttle = 0, brake = 0, handbrake = 0;
        let grabCount = 0, grabDeltaSum = 0;
        state.stickSteer = 0;

        state.shiftStickCool = Math.max(0, (state.shiftStickCool || 0) - dt);
        const _curModePre = state.hooks?.getMode?.();
        const seen = { left: false, right: false };
        for (const src of state.session.inputSources) {
          const side = src.handedness === "left" ? "left" : src.handedness === "right" ? "right" : null;
          if (!side) continue;
          seen[side] = true;

          const mesh = state.handMeshes[side];
          const poseSpace = src.gripSpace || src.targetRaySpace;
          const pose = poseSpace ? xrFrame.getPose(poseSpace, state.refSpace) : null;
          const gp = src.gamepad;
          const btns = gp?.buttons || [];
          const pressed = (i) => !!(btns[i]?.pressed || (btns[i]?.value ?? 0) > 0.45);
          const value = (i) => Math.max(0, Math.min(1, btns[i]?.value ?? (btns[i]?.pressed ? 1 : 0)));
          const prev = state.prevButtons[side];
          const edge = (i) => pressed(i) && !prev[i];
          const axes = gp?.axes || [];
          const stickX = Math.abs(axes[2] ?? 0) > 0.08 ? axes[2] : (Math.abs(axes[0] ?? 0) > 0.08 ? axes[0] : 0);
          const stickY = Math.abs(axes[3] ?? 0) > 0.12 ? axes[3] : (Math.abs(axes[1] ?? 0) > 0.12 ? axes[1] : 0);

          // XR-standard Quest 3 Touch Plus mapping:
          // [0] Trigger, [1] Squeeze/Grip, [3] Thumbstick click, [4] A/X, [5] B/Y
          if (side === "right") {
            const _isMan = !!state.hooks?.getManual?.();
            throttle = Math.max(throttle, value(0), (!_isMan && stickY < 0) ? -stickY : 0);
            if (pressed(4)) handbrake = 1;
            if (edge(5)) recenter();
            if (edge(3)) {
              try {
                state.hooks?.toggleGearbox?.();
                state.drawPauseMenu?.();
                say(state.hooks?.getManual?.() ? "КПП: МЕХАНИКА (MT)" : "КПП: АВТОМАТ (AT)", 1800);
                pulse(src, 0.4, 50);
              } catch {}
            }
            if (_curModePre === "run" && state.hooks?.getManual?.() && state.shiftStickCool <= 0 && Math.abs(stickY) > 0.65) {
              state.shiftStickCool = 0.28;
              try { state.hooks?.queueShift?.(stickY < 0 ? 1 : -1); pulse(src, 0.45, 35); } catch {}
            }
            if (stickX) state.stickSteer = stickX;
          } else {
            brake = Math.max(brake, value(0), stickY > 0 ? stickY : 0);
            if (edge(4)) { try { state.hooks?.driverWipe?.(); } catch {} }
            if (edge(5)) recenter();
            // Hold Left Y for 0.6s -> toggle IN-VR pause/menu (NEVER calls session.end(), zero crashes!)
            if (pressed(5)) {
              state.yHold += dt;
              if (state.yHold > 0.6) {
                state.yHold = 0;
                pulse(src, 0.35, 45);
                try { state.hooks?.pause?.(); } catch {}
              }
            } else {
              state.yHold = 0;
            }
            if (edge(3)) { try { state.hooks?.restartGrid?.(); } catch {} }
            if (stickX && !state.stickSteer) state.stickSteer = stickX;
          }

          state.prevButtons[side] = btns.map((b) => !!(b?.pressed || (b?.value ?? 0) > 0.5));

          const grabHeld = pressed(1);
          const gs = state.grab[side];
          let near = false;

          if (pose && mesh) {
            const pp = pose.transform.position;
            tmpV.set(pp.x, pp.y, pp.z).add(seat);
            mesh.position.copy(tmpV);
            const po = pose.transform.orientation;
            mesh.quaternion.set(po.x, po.y, po.z, po.w);
            mesh.visible = false;
            const hs = state.hands[side];
            hs.valid = true;
            hs.x = tmpV.x; hs.y = tmpV.y; hs.z = tmpV.z;
            hs.qx = po.x; hs.qy = po.y; hs.qz = po.z; hs.qw = po.w;
            hs.grip = value(1);
            hs.trigger = value(0);

            tmpLocal.copy(tmpV).sub(wheelCenter).applyQuaternion(invWheelTilt);
            const radial = Math.hypot(tmpLocal.x, tmpLocal.y);
            const radialErr = Math.abs(radial - wheelRadius);
            const depthErr = Math.abs(tmpLocal.z);
            near = (radialErr < 0.24 && depthErr < 0.30) || tmpLocal.length() < 0.36;

            // TRUE physical poke-touch for Pioneer stereo buttons (just touch with your hand, no button press needed!)
            if (state.radioCool > 0) state.radioCool -= dt;
            if (side === "right" && state.radioPanel && state.radioBtns.length === 3) {
              const _cmds = ["prev", "toggle", "next"];
              let _hitIdx = -1;
              for (let _bi = 0; _bi < 3; _bi++) {
                const _bm = state.radioBtns[_bi];
                const _wp = _bm.getWorldPosition(tmpBtn);
                const _bd = tmpV.distanceTo(_wp);
                if (_bd < 0.045) {
                  _hitIdx = _bi;
                  _bm.scale.setScalar(0.84);
                  _bm.position.z = 0.001;
                } else {
                  _bm.scale.setScalar(1.0);
                  _bm.position.z = 0.005;
                }
              }
              if (_hitIdx >= 0 && !state.radioTouched && state.radioCool <= 0) {
                state.radioTouched = true;
                state.radioCool = 0.35;
                pulse(src, 0.5, 32);
                const _ok = musicCmd(_cmds[_hitIdx]);
                const _tn = state.trackNames[state.trackIdx]?.replace(/\.[^/.]+$/, "") || "";
                state.radioMsg = _ok ? (_tn ? _tn.slice(0, 18) : "PIONEER " + _cmds[_hitIdx].toUpperCase()) : "NO MP3";
              } else if (_hitIdx < 0) {
                state.radioTouched = false;
              }
            }

            // Physical gear shifter grab check (synced to active car: E34 vs Sorento 2005!)
            const _isSor = state.carKind === "sorento";
            const _shX = _isSor ? 0.38 : 0.32;
            const _shY = _isSor ? 0.745 : 0.68;
            const _shZ = _isSor ? -0.395 : -0.385;
            const shDist = side === "right" ? Math.hypot(tmpV.x - _shX, tmpV.y - _shY, tmpV.z - _shZ) : 99;
            const shNear = side === "right" && shDist < 0.11;
            if (side === "right" && grabHeld && !gs.on && !state.hbGrab.on && (state.shiftGrab.on || shNear)) {
              if (!state.shiftGrab.on) {
                state.shiftGrab.on = true;
                state.shiftGrab.startZ = tmpV.z;
                state.shiftGrab.shifted = false;
                pulse(src, 0.4, 38);
                // Automatically switch to manual if you grab the shifter in Auto mode
                if (state.hooks && !state.hooks.getManual?.()) {
                  state.hooks.toggleGearbox?.();
                }
              }
              const dz = tmpV.z - state.shiftGrab.startZ;
              if (!state.shiftGrab.shifted && Math.abs(dz) > 0.055) {
                state.shiftGrab.shifted = true;
                const dir = dz > 0 ? 1 : -1; // pull back (+Z) = shift UP, push forward (-Z) = shift DOWN
                state.hooks?.queueShift?.(dir);
                pulse(src, 0.65, 55);
              }
              gs.on = false;
            } else if (side === "right" && state.shiftGrab.on && !grabHeld) {
              state.shiftGrab.on = false;
              state.shiftGrab.shifted = false;
            }

            // Physical handbrake lever grab check (synced to active car: E34 vs Sorento 2005!)
            const _hbX = _isSor ? 0.21 : 0.286;
            const _hbY = _isSor ? 0.575 : 0.65;
            const _hbZ = _isSor ? -0.265 : -0.24;
            const hbDist = side === "right" ? Math.hypot(tmpV.x - _hbX, tmpV.y - _hbY, tmpV.z - _hbZ) : 99;
            const hbNear = side === "right" && !state.shiftGrab.on && hbDist < 0.12;
            if (side === "right" && grabHeld && !gs.on && (state.hbGrab.on || hbNear)) {
              if (!state.hbGrab.on) {
                state.hbGrab.on = true;
                state.hbGrab.startY = tmpV.y;
                pulse(src, 0.45, 45);
              }
              const pullAmt = Math.max(0, Math.min(1, (tmpV.y - state.hbGrab.startY) / 0.14));
              state.hbGrab.pull = pullAmt;
              handbrake = Math.max(handbrake, pullAmt);
              gs.on = false;
            } else if (side === "right" && state.hbGrab.on && !grabHeld) {
              state.hbGrab.on = false;
              state.hbGrab.pull = 0;
            }

            const theta = Math.atan2(tmpLocal.y, tmpLocal.x);
            if (grabHeld && !(side === "right" && (state.hbGrab.on || state.shiftGrab.on)) && (gs.on || near)) {
              if (!gs.on) {
                gs.on = true;
                gs.theta = theta;
                gs.rimAngle = theta;
                pulse(src, 0.35, 38);
              } else if (radial > 0.03) {
                const dTheta = wrapPi(theta - gs.theta);
                gs.theta = theta;
                gs.rimAngle = wrapPi(gs.rimAngle + dTheta);
                // Looking down -Z: clockwise hand motion (negative dTheta) = turn right (+steer)
                grabDeltaSum += -dTheta;
                grabCount++;
              }
            } else {
              gs.on = false;
            }

            const mat = mesh.userData.ball.material;
            if (gs.on) {
              // While grabbing, hide controller marker so you see the real 3D game hands on the wheel!
              mesh.userData.ball.visible = false;
              mesh.userData.halo.visible = false;
            } else if (near) {
              mesh.userData.ball.visible = true;
              mat.color.setHex(0xfff0d4);
              mat.opacity = 0.55;
              mesh.userData.halo.visible = true;
            } else {
              mesh.userData.ball.visible = true;
              mat.color.setHex(0xffb574);
              mat.opacity = 0.3;
              mesh.userData.halo.visible = false;
            }
          } else {
            gs.on = false;
            if (mesh) mesh.visible = false;
          }
        }

        for (const side of ["left", "right"]) {
          if (!seen[side]) {
            state.grab[side].on = false;
            if (state.hands[side]) state.hands[side].valid = false;
            if (state.handMeshes[side]) state.handMeshes[side].visible = false;
          }
        }

        if (grabCount > 0) {
          state.wheelAngle = Math.max(-state.maxLock, Math.min(state.maxLock, state.wheelAngle + grabDeltaSum / grabCount));
        } else {
          // Gentle self-centering when hands are off the wheel
          const cObj = state.hooks?.getCar?.();
          const spdFactor = 1 + Math.min(2.2, Math.abs(cObj?.speed || 0) * 0.12);
          state.wheelAngle *= Math.exp(-2.8 * spdFactor * dt);
          if (Math.abs(state.wheelAngle) < 0.002) state.wheelAngle = 0;
        }

        const wheelSteer = Math.max(-1, Math.min(1, state.wheelAngle / state.maxLock));
        state.steer = grabCount > 0 ? wheelSteer : (Math.abs(state.stickSteer) > 0.08 ? state.stickSteer : wheelSteer);
        state.throttle = throttle;
        state.brake = brake;
        state.handbrake = handbrake;

        if (state.guideRing) {
          state.guideRing.material.opacity = grabCount > 0 ? 0.0 : 0.14;
          state.guideRing.material.color.setHex(0xffb574);
        }

        // Car selector: flip BMW E34 <-> KIA SORENTO 2005 with LEFT THUMBSTICK!
        if (state.carSelectStickCool > 0) state.carSelectStickCool -= dt;
        if (state.carSelectPanel) state.carSelectPanel.visible = !!state.carSelectOpen;
        if (state.carSelectOpen) {
          for (const _sc of (state.session?.inputSources || [])) {
            if (_sc.handedness === "left") {
              const _ax = _sc.gamepad?.axes || [];
              const _sx = Math.abs(_ax[2] ?? 0) > 0.45 ? _ax[2] : (Math.abs(_ax[0] ?? 0) > 0.45 ? _ax[0] : 0);
              if (_sx !== 0 && state.carSelectStickCool <= 0) {
                state.carSelectStickCool = 0.35;
                applyCarChoice(state.carKind === "e34" ? "sorento" : "e34");
                pulse(_sc, 0.4, 35);
              }
            } else if (_sc.handedness === "right") {
              const _b = _sc.gamepad?.buttons || [];
              if ((_b[0]?.value ?? 0) > 0.5 || _b[4]?.pressed) {
                state.carSelectOpen = false;
                if (state.carSelectPanel) state.carSelectPanel.visible = false;
                pulse(_sc, 0.45, 40);
              }
            }
          }
          // Freeze driving input while picking your car
          throttle = 0; brake = 0; handbrake = 0;
        }
        // Sync Sorento 2005 steering wheel / shifter / handbrake pivots + live gauges!
        if (state.carKind === "sorento" && state.sorentoRoot) {
          if (state.sorentoWheel) state.sorentoWheel.rotation.z = -state.wheelAngle;
          if (state.sorentoHandbrake) state.sorentoHandbrake.rotation.x = state.hbGrab.on ? state.hbGrab.pull * 0.55 : handbrake * 0.45;
          if (state.sorentoShifter) state.sorentoShifter.rotation.x = state.shiftGrab.on ? Math.max(-0.28, Math.min(0.28, state.shiftGrab.startZ * 0.1)) : 0;
          state.sorentoClusterTimer += dt;
          if (state.sorentoClusterTimer >= 0.05) {
            state.sorentoClusterTimer = 0;
            drawSorentoCluster(state.hooks?.getCar?.());
          }
        }

        const _curMode = state.hooks?.getMode?.();
        if (state.pauseCool > 0) state.pauseCool -= dt;
        if (state.pauseStickCool > 0) state.pauseStickCool -= dt;
        const _wasPauseVis = state.pausePanel?.visible;
        if (state.pausePanel) state.pausePanel.visible = (_curMode === "pause");
        if (_curMode === "pause" && !_wasPauseVis) {
          state.pauseSel = 0;
          state.pauseCool = 0.28;
          state.pauseTrigPrev = { left: true, right: true };
          state.drawPauseMenu?.();
        }
        const _execPauseCmd = (cmd) => {
          state.pauseCool = 0.35;
          if (cmd === "resume") {
            try { state.hooks?.pause?.(); } catch {}
          } else if (cmd === "restart") {
            state.wheelAngle = 0;
            state.hbGrab.on = false;
            state.shiftGrab.on = false;
            try { state.hooks?.restartGrid?.(); } catch {}
          } else if (cmd === "gearbox") {
            try { state.hooks?.toggleGearbox?.(); } catch {}
            state.drawPauseMenu?.();
            say(state.hooks?.getManual?.() ? "КПП: МЕХАНИКА (MT)" : "КПП: АВТОМАТ (AT)", 1800);
          } else if (cmd === "wipe") {
            try { state.hooks?.driverWipe?.(); } catch {}
          } else if (cmd === "switchTrack") {
            const _target = "./minus-34-fire.html?autovr=1&t=" + Date.now() + "&car=" + encodeURIComponent(state.carKind || "e34");
            const _s = state.session;
            say("Смена трассы…", 2500);
            setTimeout(() => {
              try { if (_s) _s.end().catch(() => {}); } catch {}
              setTimeout(() => { location.replace(_target); }, 450);
            }, 60);
            return;
          } else if (cmd === "carToggle") {
            applyCarChoice(state.carKind === "e34" ? "sorento" : "e34");
            state.drawPauseMenu?.();
            return;
          } else if (cmd === "garage") {
            state.wheelAngle = 0;
            state.hbGrab.on = false;
            state.shiftGrab.on = false;
            state.grab.left.on = state.grab.right.on = false;
            try { if (state.hooks?.getMode?.() === "pause") state.hooks?.pause?.(); } catch {}
            if (state.pausePanel) state.pausePanel.visible = false;
            state.garageOpen = true;
            state.garageCool = 0.45;
            state.garageTrigPrev = { left: true, right: true };
            ensureGarageScene();
            drawGarageBoard();
          }
        };
        if (_curMode === "pause") {
          // Freeze driving input while inside pause menu
          throttle = 0; brake = 0; handbrake = 0;
          let _stickDir = 0;
          let _trigClick = false;
          for (const _sc of (state.session?.inputSources || [])) {
            const _sd = _sc.handedness;
            if (_sd !== "left" && _sd !== "right") continue;
            const _ax = _sc.gamepad?.axes || [];
            const _sy = Math.abs(_ax[3] ?? 0) > 0.45 ? _ax[3] : (Math.abs(_ax[1] ?? 0) > 0.45 ? _ax[1] : 0);
            if (_sy > 0.45) _stickDir = 1;
            else if (_sy < -0.45) _stickDir = -1;
            const _b = _sc.gamepad?.buttons || [];
            const _tr = (_b[0]?.value ?? 0) > 0.55 || !!_b[0]?.pressed;
            if (_tr && !state.pauseTrigPrev[_sd]) _trigClick = true;
            state.pauseTrigPrev[_sd] = _tr;
          }
          if (_stickDir !== 0 && state.pauseStickCool <= 0 && state.pauseBtns.length) {
            state.pauseStickCool = 0.24;
            const _n = state.pauseBtns.length;
            state.pauseSel = (state.pauseSel + _stickDir + _n) % _n;
            state.drawPauseMenu?.();
            for (const _sc of (state.session?.inputSources || [])) pulse(_sc, 0.25, 25);
          }
          if (state.pauseCool <= 0) {
            if (_trigClick && state.pauseBtns[state.pauseSel]) {
              const _cmd = state.pauseBtns[state.pauseSel].userData?.cmd;
              for (const _sc of (state.session?.inputSources || [])) pulse(_sc, 0.45, 40);
              _execPauseCmd(_cmd);
            } else {
              // Quick shortcuts: Right A resumes, Left X restarts
              const _anyA = (state.session?.inputSources || []).some((sc) => sc.handedness === "right" && sc.gamepad?.buttons?.[4]?.pressed);
              const _anyX = (state.session?.inputSources || []).some((sc) => sc.handedness === "left" && sc.gamepad?.buttons?.[4]?.pressed);
              if (_anyA) _execPauseCmd("resume");
              else if (_anyX) _execPauseCmd("restart");
            }
            // Keep physical poke-touch on pause buttons working too
            const _rh = state.hands.right;
            if (_rh?.valid && state.pauseBtns.length) {
              let _pHit = -1;
              for (let _pi = 0; _pi < state.pauseBtns.length; _pi++) {
                const _pm = state.pauseBtns[_pi];
                const _wp = _pm.getWorldPosition(tmpBtn);
                if (Math.abs(_rh.x - _wp.x) < 0.17 && Math.abs(_rh.y - _wp.y) < 0.030 && Math.abs(_rh.z - _wp.z) < 0.08) {
                  _pHit = _pi;
                  if (state.pauseSel !== _pi) { state.pauseSel = _pi; state.drawPauseMenu?.(); }
                }
              }
              if (_pHit >= 0 && !state.pauseTouched) {
                state.pauseTouched = true;
                _execPauseCmd(state.pauseBtns[_pHit].userData?.cmd);
              } else if (_pHit < 0) {
                state.pauseTouched = false;
              }
            }
          }
        }
        if (_curMode === "ready" && (throttle > 0.08 || brake > 0.08 || grabCount > 0)) {
          try { state.hooks.leaveTitle?.(); } catch {}
          try { state.hooks.introGo?.(); } catch {}
        }
        // In crash / finish mode: ANY face button or Trigger restarts cleanly; B/Y exits VR to HTML menu!
        if (_curMode === "crash" || _curMode === "done") {
          const _rPrev = state.prevButtons.right || [];
          const _lPrev = state.prevButtons.left || [];
          const _wantRestart = state.crashCooldown <= 0 && (
            throttle > 0.5 ||
            (state.session?.inputSources || []).some((sc) => {
              const b = sc.gamepad?.buttons || [];
              return !!(b[4]?.pressed || b[3]?.pressed);
            })
          );
          if (_wantRestart) {
            state.crashCooldown = 1.2;
            state.wheelAngle = 0;
            state.hbGrab.on = false;
            state.shiftGrab.on = false;
            state.grab.left.on = state.grab.right.on = false;
            try { state.hooks?.restartGrid?.(); } catch {}
          }
          // Pressing BOTH B and Y together exits VR back to flat menu
          const _bothBY = !!((state.session?.inputSources || []).filter((sc) => sc.gamepad?.buttons?.[5]?.pressed).length >= 2);
          if (_bothBY) {
            state.crashCooldown = 1.2;
            state.wheelAngle = 0;
            try { state.hooks?.restartGrid?.(); } catch {}
          }
        }
        if (state.crashCooldown > 0) state.crashCooldown -= dt;
        if (state.gearCtx && state.gearTex) {
          const _cG = state.hooks?.getCar?.();
          const _mG = !!state.hooks?.getManual?.();
          const _gV = _cG?.gear < 0 ? 'R' : (_cG?.gear > 0 ? String(_cG.gear) : 'N');
          const _txt = (_mG ? 'MT · ' : 'AT · ') + _gV;
          if (_txt !== state.lastGearTxt) {
            state.lastGearTxt = _txt;
            const x = state.gearCtx; x.clearRect(0,0,256,80); x.fillStyle = _mG ? 'rgba(32,18,8,0.88)' : 'rgba(10,14,20,0.78)'; x.fillRect(0,0,256,80);
            x.strokeStyle = _mG ? '#ffb574' : '#64748b'; x.lineWidth = 4; x.strokeRect(2,2,252,76);
            x.fillStyle = _mG ? '#ffb574' : '#cbd5e1'; x.font = 'bold 42px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(_txt, 128, 42);
            state.gearTex.needsUpdate = true;
          }
        }

        // Update tiny in-VR diagnostic HUD strip (~12 Hz)
        state.fpsCount++;
        state.hudTimer += dt;
        if (state.hudCtx && state.hudTimer >= 0.25) {
          state.fpsVal = Math.round(state.fpsCount / Math.max(0.001, state.hudTimer));
          state.fpsCount = 0;
          state.hudTimer = 0;
          const ctx = state.hudCtx;
          ctx.clearRect(0, 0, 512, 64);
          ctx.fillStyle = "rgba(8, 12, 20, 0.72)";
          ctx.fillRect(0, 0, 512, 64);
          ctx.fillStyle = "#ffb574";
          ctx.font = "bold 20px monospace";
          const cHud = state.hooks?.getCar?.();
          const kmh = Math.round((cHud?.speed || 0) * 3.6);
          const mStr = state.hooks?.getMode?.() ?? "?";
          const gState = state.hooks?.getGrid?.() ?? "?";
          const gStr = grabCount > 0 ? "GRAB" : "free";
          const errShort = state.lastErr ? " !" + state.lastErr.slice(0, 16) : "";
          const boxMode = state.hooks?.getManual?.() ? "MT" : "AT";
          const gNum = (cHud?.gear ?? 0) < 0 ? "R" : (cHud?.gear ?? 0);
          ctx.fillText(`v34 ${state.fpsVal}fps ${kmh}km/h ${boxMode}:${gNum} ${gStr}`, 14, 28);
          ctx.fillStyle = state.lastErr ? "#ff7b7b" : "#cfe0f5";
          ctx.font = "16px monospace";
          const rMsg = (mStr === "crash" || mStr === "done") ? "  [A/X/TRIG]=RESTART" : (mStr === "pause" ? "  PAUSED [Hold Y]=RESUME" : (state.radioMsg ? "  " + state.radioMsg : ""));
          ctx.fillText(`mode:${mStr} grid:${gState}${rMsg}${errShort}`, 14, 52);
          state.hudTex.needsUpdate = true;
        }
      }

      async function enter() {
        if (location.protocol === "file:") {
          say("WebXR не работает с file://. Запусти локальный сервер (start-vr.bat) и открой http://localhost:8080/minus-34-vr.html", 8000);
          return;
        }
        if (!navigator.xr) {
          say("В этом браузере нет WebXR. Открой страницу в Meta Quest Browser.", 6000);
          return;
        }
        const ok = await navigator.xr.isSessionSupported("immersive-vr").catch(() => false);
        if (!ok) {
          say("VR-шлем не обнаружен или immersive-vr не поддерживается.", 6000);
          return;
        }
        try {
          ensureVisuals();
          const session = await navigator.xr.requestSession("immersive-vr", {
            optionalFeatures: ["local", "local-floor", "hand-tracking"]
          });
          renderer.xr.enabled = true;
          renderer.xr.setReferenceSpaceType("local");
          if (renderer.xr.setFramebufferScaleFactor) renderer.xr.setFramebufferScaleFactor(0.85);
          await renderer.xr.setSession(session);
          if (renderer.xr.setFoveation) renderer.xr.setFoveation(1);
          try { if (session.supportedFrameRates?.includes?.(72)) session.updateTargetFrameRate?.(72); } catch {}
          renderer.shadowMap.autoUpdate = false;

          state.session = session;
          state.refSpace = renderer.xr.getReferenceSpace();
          state.active = true;
          state.offset.set(0, 0, 0);
          state.wheelAngle = 0;
          state.steer = 0;
          state.lastTime = performance.now();

          state.origWcParent = wc.parent;
          state.origCamParent = cam.parent;
          world.add(state.worldRig);
          state.worldRig.add(wc);
          room.add(state.seatRig);
          state.seatRig.add(cam);
          // Add soft fill lights so real 3D driver gloves/arms pop clearly in Quest 3
          for (const L of state.cabinLights) room.add(L);
          // Diagnostic FPS HUD strip hidden for clean immersion
          if (state.hudMesh) { state.hudMesh.visible = true; room.add(state.hudMesh); }
          if (state.radioPanel) room.add(state.radioPanel);
          if (state.pausePanel) room.add(state.pausePanel);
          if (!state.gearBadge) {
            const gc = document.createElement('canvas'); gc.width = 256; gc.height = 80;
            state.gearCtx = gc.getContext('2d'); state.gearTex = new T.CanvasTexture(gc);
            const gm = new T.Mesh(new T.PlaneGeometry(0.11, 0.036), new T.MeshBasicMaterial({ map: state.gearTex, transparent: true, opacity: 0.94, depthTest: false }));
            gm.position.set(driverAxisX, 1.035, -0.49); gm.rotation.x = -0.25; gm.renderOrder = 955;
            state.gearBadge = gm;
          }
          room.add(state.gearBadge);

          if (state.sorentoRoot) room.add(state.sorentoRoot);
          const _urlCar = new URLSearchParams(location.search).get("car");
          if (_urlCar === "sorento" || _urlCar === "e34") {
            state.carKind = _urlCar;
            applyCarChoice(_urlCar);
          }
          state.garageOpen = false;
          ensureSorentoLoaded();
          loadLocalPlaylist();
          // Hide floating debug rings/balls completely — use the game's real 3D hands & wheel!
          state.guideRing.visible = false;
          state.handMeshes.left.visible = false;
          state.handMeshes.right.visible = false;

          // Shrink unused flat-screen HalfFloatType render targets to free Quest 3 GPU VRAM
          try {
            if (typeof landscape !== "undefined") landscape.setSize(64, 64);
            if (typeof cockpit !== "undefined") cockpit.setSize(64, 64);
          } catch {}
          // Jump straight out of menu autopilot into the real driver seat
          state.lastErr = "";
          try { state.hooks?.leaveTitle?.(); } catch (e) { state.lastErr = "leave:" + e.message; }
          try { if (state.hooks?.getMode?.() === "ready") state.hooks?.introGo?.(); } catch (e) { state.lastErr = "go:" + e.message; }
          try { const c0 = state.hooks?.getCar?.(); if (c0) state.hooks?.streamAround?.(c0.s); } catch (e) { state.lastErr = "str:" + e.message; }
          try {
            if (typeof wc !== "undefined") { wc.near = 0.05; wc.far = 420; wc.updateProjectionMatrix(); }
            if (typeof cam !== "undefined") { cam.near = 0.05; cam.far = 420; cam.updateProjectionMatrix(); }
            session.updateRenderState({ depthNear: 0.05, depthFar: 420 });
          } catch {}

          session.addEventListener("end", cleanup);
          renderer.setAnimationLoop((time, frame) => {
            state.xrTarget = renderer.getRenderTarget();
            state.renderedThisTick = false;
            try {
              poll(frame);
              state.hooks?.animate?.(time);
            } catch (err) {
              state.lastErr = String(err?.message || err);
              console.error("VR tick error:", err);
            }
            if (state.active && !state.renderedThisTick && frame) {
              try {
                const stFallback = state.hooks?.getCar?.() || null;
                if (stFallback) {
                  try { state.hooks?.streamAround?.(stFallback.s); } catch {}
                  try { updateScene(stFallback); } catch {}
                  try { updateCar(stFallback, null); } catch {}
                  bodyOrientation.setFromEuler(seatAxes.set(stFallback.roadPitch + stFallback.bodyPitch, -stFallback.body, stFallback.roadRoll + stFallback.bodyRoll, "YXZ"));
                  headOrigin.set(stFallback.x, cockpitMassCentre.y + 0.217 + stFallback.ht + stFallback.roadY, -stFallback.s);
                }
                const seat = baseSeatPos(state.seatRig.position);
                state.seatRig.rotation.set(0, 0, 0);
                state.worldRig.quaternion.copy(bodyOrientation);
                state.worldRig.position.copy(seat).sub(cockpitMassCentre).applyQuaternion(bodyOrientation).add(headOrigin);
                wc.position.set(0, 0, 0);
                wc.quaternion.identity();
                cam.position.set(0, 0, 0);
                cam.quaternion.identity();
                state.worldRig.updateMatrixWorld(true);
                state.seatRig.updateMatrixWorld(true);
                renderer.setScissorTest(false);
                renderer.setRenderTarget(state.xrTarget);
                renderer.xr.enabled = true;
                if (renderer.xr.cameraAutoUpdate) renderer.xr.updateCamera(wc);
                const xrCamFb = renderer.xr.getCamera();
                if (xrCamFb) {
                  xrCamFb.updateMatrixWorld(true);
                  try { cacheFog(xrCamFb); } catch {}
                }
                if (stFallback) {
                  try { updRoad(stFallback.t, stFallback.s, null); } catch {}
                }
                renderer.autoClear = true;
                if (lightUniforms.fogLimit) lightUniforms.fogLimit.value = 185;
                renderer.setClearColor(0x0c1626, 1);
                renderer.render(world, wc);
                renderer.autoClear = false;
                renderer.clearDepth();
                renderer.render(room, cam);
                renderer.autoClear = true;
              } catch (e2) {
                state.lastErr = String(e2?.message || e2);
                console.error("VR fallback error:", e2);
              }
            }
          });

          const b = getBtn();
          if (b) {
            b.textContent = "Выйти из VR";
            b.classList.add("active");
          }
          say("VR активен! Grip — крутить руль · R-триггер — газ · L-триггер — тормоз · B/Y — центр вида", 6000);
        } catch (err) {
          console.error("VR start error:", err);
          say("Не удалось запустить VR: " + (err?.message || err), 6000);
        }
      }

      function cleanup() {
        if (!state.active) return;
        state.active = false;
        renderer.setAnimationLoop(null);
        renderer.xr.enabled = false;
        renderer.setClearColor(0, 0);
        try { cam.near = 0.025; cam.far = 12; cam.updateProjectionMatrix(); } catch {}
        state.session = null;
        state.refSpace = null;
        state.frame = null;
        state.xrTarget = null;
        state.steer = state.throttle = state.brake = state.handbrake = state.wheelAngle = 0;
        state.grab.left.on = state.grab.right.on = false;

        if (state.origWcParent) state.origWcParent.add(wc);
        else world.add(wc);
        if (state.origCamParent) state.origCamParent.add(cam);
        else room.add(cam);
        world.remove(state.worldRig);
        room.remove(state.seatRig);
        for (const L of state.cabinLights) room.remove(L);
        if (state.hudMesh) room.remove(state.hudMesh);
        if (state.radioPanel) room.remove(state.radioPanel);
        if (state.pausePanel) room.remove(state.pausePanel);
        if (state.gearBadge) room.remove(state.gearBadge);
        state.carSelectOpen = false;
        state.garageOpen = false;
        if (state.carSelectPanel) room.remove(state.carSelectPanel);
        if (state.sorentoRoot) room.remove(state.sorentoRoot);
        applyCarChoice("e34");
        if (state.guideRing) { state.guideRing.visible = false; room.remove(state.guideRing); }
        if (state.handMeshes.left) { state.handMeshes.left.visible = false; room.remove(state.handMeshes.left); }
        if (state.handMeshes.right) { state.handMeshes.right.visible = false; room.remove(state.handMeshes.right); }

        const b = getBtn();
        if (b) {
          b.textContent = "VR · Quest 3";
          b.classList.remove("active");
        }
        try {
          if (typeof sizeDrive === "function") {
            const sz = desktopRenderSize();
            sizeDrive(sz.width, sz.height);
          }
        } catch {}
        if (state.hooks?.animate) requestAnimationFrame(state.hooks.animate);
      }

      async function toggle() {
        if (state.active && state.session) {
          await state.session.end().catch(() => cleanup());
        } else {
          await enter();
        }
      }

      document.addEventListener("click", (e) => {
        if (e.target && e.target.id === "vrBtn") toggle();
        if (e.target && e.target.id === "vrMusicBtn") document.getElementById("vrMusicDir")?.click();
      });
      function openMusicDB() {
        return new Promise((res, rej) => {
          const req = indexedDB.open("minus34_vr_music", 1);
          req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("tracks")) req.result.createObjectStore("tracks", { keyPath: "id", autoIncrement: true }); };
          req.onsuccess = () => res(req.result);
          req.onerror = () => rej(req.error);
        });
      }
      (async () => {
        try {
          const db = await openMusicDB();
          const tx = db.transaction("tracks", "readonly");
          const rows = await new Promise((res, rej) => { const r = tx.objectStore("tracks").getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); });
          if (rows.length) {
            rows.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
            const urls = rows.map((r) => URL.createObjectURL(r.blob));
            const names = rows.map((r) => r.name);
            setPlaylistTracks(urls, names);
            const mb = document.getElementById("vrMusicBtn");
            if (mb) mb.textContent = "🎵 Треков: " + rows.length;
          }
        } catch {}
      })();
      document.getElementById("vrMusicDir")?.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || [])
          .filter((f) => /\.(mp3|m4a|aac|ogg|wav|flac|opus)$/i.test(f.name))
          .sort((a, b) => a.name.localeCompare(b.name));
        if (!files.length) { say("В выбранной папке нет аудиофайлов (.mp3 / .m4a)", 3500); return; }
        const urls = files.map((f) => URL.createObjectURL(f));
        const names = files.map((f) => f.name);
        setPlaylistTracks(urls, names);
        const mb = document.getElementById("vrMusicBtn");
        if (mb) mb.textContent = "🎵 Треков: " + files.length;
        say("Загружено и сохранено треков: " + files.length, 3500);
        try {
          const db = await openMusicDB();
          const bufs = await Promise.all(files.map(async (f) => ({ name: f.name, blob: new Blob([await f.arrayBuffer()], { type: f.type || "audio/mpeg" }) })));
          const tx = db.transaction("tracks", "readwrite");
          const st = tx.objectStore("tracks");
          st.clear();
          for (const item of bufs) st.add(item);
        } catch {}
      });
      if (new URLSearchParams(location.search).get("autovr") === "1") {
        const _sp = document.createElement("div");
        _sp.style.cssText = "position:fixed;inset:0;z-index:9999;background:#0a0d12;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;";
        const _bt = document.createElement("button");
        _bt.type = "button";
        _bt.textContent = "ВОЙТИ В VR · ЗИМНЯЯ НОЧЬ";
        _bt.style.cssText = "padding:22px 44px;border-radius:16px;border:2px solid #ffb574;background:#ffb574;color:#1b1009;font-size:24px;font-weight:800;cursor:pointer;box-shadow:0 12px 40px #ffb57455;";
        _sp.append(_bt);
        document.body.append(_sp);
        const _go = async () => { _sp.remove(); await enter(); };
        _bt.addEventListener("click", _go);
        setTimeout(() => { enter().then(() => { if (state.active) _sp.remove(); }).catch(() => {}); }, 600);
      }
      window.__vrDebug = state;
      return { state, baseSeatPos, recenter, poll, toggle };
    })();
