'use strict';

// A single draw function is built per run. Random choices never change between frames.
const celebrations = (() => {
  const tau = 2 * Math.PI;
  const pastels = ['#ef6773','#f69d67','#efc370','#b6ca87','#77c3b4','#74aed6','#979ed1','#d596c9'];
  const blues = ['#72afdb','#86c5e1','#82b6de'];
  const random = (a, b) => a + Math.random() * (b - a);
  const pick = colors => colors[Math.floor(Math.random() * colors.length)];
  const ease = t => t * (2 - t);
  const fade = t => Math.min(1, t * 7, (1 - t) * 2.6);
  const circle = (angle, r) => [Math.cos(angle) * r, Math.sin(angle) * r];

  function particles(min, max, build) {
    const count = min === max ? min : Math.floor(random(min, max + 1));
    const items = Array.from({length: count}, (_, i) => build(i, count));
    return (view, time) => {
      for (const draw of items) draw(view, time);
    };
  }

  // Timing is a fraction of the effect duration.
  function during(start, length, draw) {
    return (view, time) => {
      const t = (time - start) / length;
      if (t >= 0 && t < 1) draw(view, t);
    };
  }

  function bubble({ctx}, x, y, r, color, opacity) {
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 1.02, 0, 0, tau);
    ctx.globalAlpha = .3 * opacity;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.globalAlpha = .52 * opacity;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function ring({ctx}, x, y, radius, color, opacity, width, aspect = 1) {
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * aspect, 0, 0, tau);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = opacity;
    ctx.stroke();
  }

  function rise() {
    return particles(22, 28, (i, n) => {
      const x = (i + Math.random()) / n;
      const r = random(6, 26), color = pick(pastels), phase = random(0, tau);
      const drift = random(-26, 26);
      return during(random(0, .21), random(.65, .79), (v, t) => {
        bubble(v, v.w*x + drift*t + 10*Math.sin(phase+t*7),
          v.h+r - (v.h+2*r)*ease(t), r*(.72+.38*t), color, fade(t));
      });
    });
  }

  function chainPop() {
    return particles(13, 18, (i, n) => {
      const x = random(.08,.92), y = random(.08,.92), r = random(12,31);
      const color = pick(pastels), phase = random(0,tau);
      return during(i/n*.65 + random(0,.025), random(.26,.325), (v,t) => {
        const cx = x*v.w, cy = y*v.h;
        if (t < .48) {
          bubble(v,cx,cy,r*ease(t/.48),color,Math.min(1,t*8));
          return;
        }
        const p = (t-.48)/.52;
        ring(v,cx,cy,r*(1+ease(p)*1.55),color,.64*(1-p),1.6);
        for (let j=0; j<7; j++) {
          const [dx,dy] = circle(phase+tau*j/7,r*(1+ease(p)*(1.4+j%3*.4)));
          bubble(v,cx+dx,cy+dy+18*p*p,3.4-p*2,color,1-p);
        }
      });
    });
  }

  function rippleTrain(colors, spacing, width) {
    return particles(colors.length, colors.length, i => {
      const delay = i * spacing;
      return during(delay, 1-(colors.length-1)*spacing, (v,t) => {
        const radius = v.far * ease(t);
        ring(v,v.x,v.y,radius,colors[i],(.8-.45*t)*(1-t*t),width*(1-.65*t));
      });
    });
  }

  function bigRipple() {
    return rippleTrain(Array.from({length:4}, () => pick(blues)),random(.075,.095),3.2);
  }

  function rainbowRipple() {
    const colors = pastels.slice();
    if (Math.random()<.5) colors.reverse();
    return rippleTrain(colors,random(.044,.056),5);
  }

  function fireworks() {
    return particles(50, 68, (i,n) => {
      const angle = tau*(i+Math.random())/n, speed = random(.38,1.14);
      const [dx,dy] = circle(angle,speed);
      const color = pick(pastels), r = random(4,16);
      return during(random(0,.105),random(.64,.89),(v,t) => {
        const distance = v.unit*ease(t);
        bubble(v,v.x+dx*distance,v.y+dy*distance+v.h*.12*t*t,
          r*(1-.42*t),color,Math.min(1,t*22)*(1-t*t));
      });
    });
  }

  function fountain() {
    return particles(44, 58, (i,n) => {
      const dx = random(-.56,.56), lift = random(.58,.97)-Math.abs(dx)*.35;
      const color = pick(pastels), r = random(5,19);
      return during(i/n*.36,random(.51,.64),(v,t) => {
        bubble(v,v.w*(.5+dx*t),v.h*(1-lift*3*t*(1-.75*t))+r,
          r*(.65+.45*t),color,fade(t));
      });
    });
  }

  function waterDrop() {
    const color = pick(blues);
    return (v,t) => {
      const {ctx,w,h} = v;
      const x = w/2, y = h/2;
      if (t < .27) {
        const p = t/.27, bottom = y*p*p;
        ctx.beginPath();
        ctx.save();
        ctx.translate(x, bottom);
        ctx.scale(.8, .8);
        ctx.moveTo(0,-35);
        ctx.bezierCurveTo(-3,-24,-22,-5,0,0);
        ctx.bezierCurveTo(22,-5,3,-24,0,-35);
        ctx.fillStyle = color;
        ctx.globalAlpha = .67;
        ctx.fill();
        ctx.restore();
        return;
      }
      for (let i=0; i<4; i++) {
        const p = (t-.27-.08*i)/.49;
        if (p>=0 && p<1) ring(v,x,y,v.w*.64*ease(p),color,.72*(1-p),2.3-p,.42);
      }
      const p = (t-.27)/.27;
      if (p<1) for (const sign of [-1,1]) {
        bubble(v,x+sign*56*p,y-210*p*(1-p),5,color,1-p);
      }
    };
  }

  function spiral() {
    const direction = Math.random()<.5 ? -1 : 1, phase = random(0,tau);
    return particles(52,65,(i,n) => {
      const f = i/n, r = random(4,13), color = pick(pastels);
      return during(f*.24,.76,(v,t) => {
        const angle = phase + i%3*tau/3 + direction*(ease(t)*6.4-f*1.9);
        const [dx,dy] = circle(angle,v.unit*ease(t)*(.13+.8*f));
        bubble(v,v.w/2+dx,v.h/2+dy,r,color,fade(t));
      });
    });
  }

  function flower() {
    const petals = Math.floor(random(7,10)), phase = random(0,tau);
    const colors = [pick(['#f69ebe','#e997ad','#e3a4d7']),pick(['#abb3e8','#96cfce']), '#efc370'];
    return particles(petals*3,petals*3,i => {
      const row = Math.floor(i/petals);
      const angle = phase + (i%petals + row*.5)*tau/petals;
      const size = random(.93,1.06);
      return during(.025*(i%petals)+row*.06,.67,(v,t) => {
        const bloom = ease(Math.min(1,t*1.85));
        const [dx,dy] = circle(angle,v.unit*(.37-row*.115)*bloom);
        bubble(v,v.w/2+dx,v.h/2+dy,v.unit*(.106-row*.025)*bloom*size,colors[row],fade(t));
      });
    });
  }

  function glow({ctx},x,y,r,color,opacity) {
    const light = ctx.createRadialGradient(x,y,0,x,y,r);
    light.addColorStop(0,'#ffffff');
    light.addColorStop(.26,color);
    light.addColorStop(1,color+'00');
    ctx.globalAlpha = opacity;
    ctx.fillStyle = light;
    ctx.fillRect(x-r,y-r,r*2,r*2);
  }

  function floatingLights() {
    return particles(32,46,() => {
      const x=random(0,1), y=random(.05,1.1), r=random(7,23);
      const color=pick(['#ffce83','#ffdd9c','#ffd5b7','#dddff4']);
      const phase=random(0,tau), lift=random(35,100);
      return during(random(0,.28),random(.53,.72),(v,t) => {
        const pulse = Math.sin(Math.PI*t);
        glow(v,v.w*x+14*Math.sin(phase+t*4),v.h*y-lift*t,r*(.65+.35*pulse),color,.77*pulse);
      });
    });
  }

  function shootingStars() {
    return particles(21,30,() => {
      const x=random(.05,1.25), y=random(-.15,.88), r=random(2.5,5);
      const [dx,dy]=circle(random(2.28,2.6),random(.4,.94));
      const color=pick(['#86b4df','#b6a3df','#eaba73']);
      return during(random(0,.55),random(.28,.45),(v,t) => {
        const px=v.w*x+v.unit*dx*t, py=v.h*y+v.unit*dy*t;
        const tx=px-dx*72, ty=py-dy*72;
        const trail=v.ctx.createLinearGradient(tx,ty,px,py);
        trail.addColorStop(0,color+'00');
        trail.addColorStop(1,color);
        v.ctx.globalAlpha=fade(t)*.72;
        v.ctx.strokeStyle=trail;
        v.ctx.lineWidth=r*.76;
        v.ctx.beginPath();
        v.ctx.moveTo(tx,ty);
        v.ctx.lineTo(px,py);
        v.ctx.stroke();
        glow(v,px,py,r*2,color,fade(t));
      });
    });
  }

  function goldenCelebration(overlay, message, reduced) {
    message.style.color = document.documentElement.classList.contains('dark') ? '#ffd889' : '#995b08';
    if (reduced) return;
    const colors = ['#ffca42', '#ef9e23', '#ffe697', '#bd7924'];
    const width = overlay.clientWidth, height = overlay.clientHeight;
    const unit = Math.min(width, height);
    const star = 'polygon(50% 0,63% 36%,100% 50%,63% 64%,50% 100%,37% 64%,0 50%,37% 36%)';

    function piece(x, y, size, color, shape, frames, delay, duration) {
      const node = document.createElement('i');
      node.setAttribute('aria-hidden', 'true');
      Object.assign(node.style, {
        position: 'absolute', left: x + 'px', top: y + 'px', width: size + 'px',
        height: size + 'px', background: color, opacity: 0, ...shape
      });
      overlay.append(node);
      node.animate(frames.map(([dx, dy, angle, scale, opacity]) => ({
        transform: 'translate(-50%,-50%) translate(' + dx + 'px,' + dy + 'px) rotate(' + angle + 'deg) scale(' + scale + ')',
        opacity
      })), { delay, duration, fill: 'both' });
    }

    const centers = [[.5,.22],[.17,.38],[.81,.36],[.29,.72],[.76,.79]];
    centers.forEach(([x,y], j) => {
      for (let i = 0; i < 20; i++) {
        const angle = i * tau / 20;
        const radius = unit * (i % 2 ? .16 : .28);
        const dx = Math.cos(angle) * radius, dy = Math.sin(angle) * radius;
        piece(x*width, y*height, i%2 ? 9 : 16, colors[(i%2+j*2)%colors.length],
          { clipPath: star }, [[0,0,0,.2,0],[dx*.75,dy*.75,45,1,1],
            [dx*.95,dy*.95+10,90,.85,.9],[dx,dy+38,135,.3,0]], 140+j*310, 1360);
      }
    });
    piece(width/2, height/2-68, 76, 'linear-gradient(120deg,#c78010,#ffda61 40%,#fff1ad 55%,#da8d0a)',
      { clipPath: 'polygon(0 23%,28% 44%,50% 7%,72% 44%,100% 23%,88% 78%,85% 78%,85% 84%,88% 84%,88% 93%,12% 93%,12% 84%,15% 84%,15% 78%,12% 78%)' },
      [[0,20,-12,.3,0],[0,0,4,1.1,1],[0,-4,0,1,1],[0,0,0,1,1],[0,-12,0,.9,0]], 0, 2750);

    for (let index = 0; index < 12; index++) {
      const lane = index % 12;
      const row = Math.floor(index / 12);
      const bubble = document.createElement('i');
      bubble.className = 'celebration-bubble';
      bubble.setAttribute('aria-hidden', 'true');
      const size = 12 + Math.random() * 40;
      const rgb = '251,191,55';
      bubble.style.width = size + 'px';
      bubble.style.height = size + 'px';
      bubble.style.left = ((lane + .18 + Math.random() * .64) * 100 / 12) + '%';
      bubble.style.marginLeft = (-size / 2) + 'px';
      bubble.style.animationDelay = (row * .26 + Math.random() * .28) + 's';
      bubble.style.backgroundColor = 'rgba(' + rgb + ',.3)';
      bubble.style.borderColor = 'rgba(' + rgb + ',.52)';
      bubble.style.setProperty('--drift', (Math.random() * 42 - 21) + 'px');
      overlay.append(bubble);
    }
  }

  // Weights are percentages. Keep the existing gold animation in its own 1% slot.
  const effects = [
    { id:'rise', name:'Bubble Rise', duration:2800, weight:9, build:rise },
    { id:'chain', name:'Chain Pop', duration:2700, weight:9, build:chainPop },
    { id:'ripple', name:'Big Ripple', duration:2850, weight:9, build:bigRipple },
    { id:'fireworks', name:'Bubble Fireworks', duration:2550, weight:9, build:fireworks },
    { id:'fountain', name:'Bubble Fountain', duration:2800, weight:9, build:fountain },
    { id:'drop', name:'Water Drop', duration:2900, weight:9, build:waterDrop },
    { id:'spiral', name:'Bubble Spiral', duration:2800, weight:9, build:spiral },
    { id:'flower', name:'Bubble Flower', duration:2800, weight:9, build:flower },
    { id:'lights', name:'Floating Lights', duration:2950, weight:9, build:floatingLights },
    { id:'rainbow', name:'Rainbow Ripple', duration:2950, weight:9, build:rainbowRipple },
    { id:'stars', name:'Shooting Stars', duration:2650, weight:9, build:shootingStars },
    { id:'gold', name:'Golden Celebration', duration:2800, weight:1, mount:goldenCelebration }
  ];

  function choose(roll = Math.random()) {
    let end = 0;
    for (let i = effects.length - 1; i >= 0; i--) {
      end += effects[i].weight;
      if (roll < end / 100) return effects[i];
    }
    return effects[0];
  }

  const overlay = document.getElementById('celebration');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let frameId, timeout, observer;
  function stop() {
    cancelAnimationFrame(frameId);
    clearTimeout(timeout);
    observer?.disconnect();
    observer = null;
    overlay.replaceChildren();
  }

  function play(origin, effect = choose()) {
    stop();
    const message = document.createElement('div');
    message.className = 'celebration-message';
    message.textContent = tr('Congratulations!');
    message.style.animationDuration = effect.duration + 'ms';
    message.style.zIndex = '1';
    if (effect.mount) effect.mount(overlay, message, motion.matches);
    else if (!motion.matches) {
      const layer = document.createElement('canvas');
      layer.setAttribute('aria-hidden','true');
      layer.style.cssText = 'width:100%;height:100%;pointer-events:none';
      overlay.append(layer);
      const ctx = layer.getContext('2d');
      const draw = effect.build();
      const bounds = overlay.getBoundingClientRect();
      const fx = origin ? (origin.x-bounds.left)/bounds.width : .5;
      const fy = origin ? (origin.y-bounds.top)/bounds.height : .5;
      let view;
      function resize() {
        const w = overlay.clientWidth || 1, h = overlay.clientHeight || 1;
        const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2000000/(w*h)));
        if (view && view.w === w && view.h === h && view.scale === scale) return;
        layer.width = Math.ceil(w*scale);
        layer.height = Math.ceil(h*scale);
        ctx.setTransform(scale,0,0,scale,0,0);
        const x = fx*w, y = fy*h;
        view = {ctx,w,h,x,y,scale,unit:Math.min(w,h),far:Math.hypot(Math.max(x,w-x),Math.max(y,h-y))};
      }
      resize();
      observer = new ResizeObserver(resize);
      observer.observe(overlay);
      const start = performance.now();
      function tick(now) {
        const t = Math.max(0,(now-start)/effect.duration);
        if (t>=1) return stop();
        ctx.clearRect(0,0,view.w,view.h);
        draw(view,t);
        frameId = requestAnimationFrame(tick);
      }
      frameId = requestAnimationFrame(tick);
    }
    overlay.append(message);
    timeout = setTimeout(stop, effect.duration);
  }
  motion.addEventListener?.('change', stop);
  return { effects, choose, play, stop };
})();
