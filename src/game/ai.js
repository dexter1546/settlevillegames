import { UNITS, BUILDINGS, CROPS } from './constants.js';

// Az ellenfel ugyanazokat a szabalyokat hasznalja, mint a jatekos:
// a hos kigyujti a varoshaza arat, felepul a telepules, a hazakbol
// lakosok lesznek, a termelo epuletek dolgoznak, a katonak adot szednek
// es hullamokban tamadnak.

const DIFFICULTY = {
  easy:   { houses: 4, firstAttack: 420, waveStart: 3, waveGrow: 2, armyCap: 14, tick: 1.35 },
  normal: { houses: 6, firstAttack: 300, waveStart: 4, waveGrow: 3, armyCap: 24, tick: 1.0 },
  hard:   { houses: 8, firstAttack: 220, waveStart: 5, waveGrow: 4, armyCap: 36, tick: 0.75 },
};

export class AIController {
  constructor(game, playerId, difficulty = 'normal') {
    this.g = game;
    this.id = playerId;
    this.cfg = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.t = 0;
    this.timers = { hero: 0.5, build: 4, train: 3, army: 6, upgrade: 25, craft: 5 };
    this.waveSize = this.cfg.waveStart;
    this.attacking = false;
    this.attackTarget = null;
  }

  get player() { return this.g.players[this.id]; }

  update(dt) {
    if (this.g.status !== 'playing' || this.player.defeated) return;
    this.t += dt;
    const s = this.cfg.tick;
    for (const k in this.timers) this.timers[k] -= dt;
    if (this.timers.hero <= 0) { this.timers.hero = 2 * s; this.manageHero(); }
    if (this.timers.build <= 0) { this.timers.build = 4 * s; this.manageBuild(); }
    if (this.timers.train <= 0) { this.timers.train = 3 * s; this.manageTraining(); }
    if (this.timers.army <= 0) { this.timers.army = 3 * s; this.manageArmy(); }
    if (this.timers.upgrade <= 0) { this.timers.upgrade = 20 * s; this.manageUpgrade(); }
    if (this.timers.craft <= 0) { this.timers.craft = 6 * s; this.manageCraft(); this.manageFields(); }
  }

  home() {
    const hall = this.g.townhallOf(this.id);
    if (hall) return { x: hall.x, y: hall.y };
    const any = this.g.buildings.find((b) => b.player === this.id)
      || this.g.units.find((u) => u.player === this.id);
    return any ? { x: any.x, y: any.y } : this.player.startTile;
  }

  count(type) {
    return this.g.buildings.filter((b) => b.player === this.id && b.type === type).length;
  }

  army() {
    return this.g.units.filter((u) => u.player === this.id && u.type !== 'citizen' && u.type !== 'hero');
  }

  // ------------------------------------------------------------ a hos dolga

  manageHero() {
    const hero = this.g.heroOf(this.id);
    if (!hero) return;

    // ha van befejezetlen epulet, a hos epit
    const site = this.g.buildings.find((b) => b.player === this.id && (!b.built || b.upgrading));
    if (site) {
      if (hero.task.type !== 'build' || hero.task.targetId !== site.id) {
        this.g.commandBuild([hero.id], site);
      }
      return;
    }

    // meg nincs varoshaza -> gyujtsuk ossze az arat
    if (!this.g.townhallOf(this.id)) {
      const cost = BUILDINGS.townhall.cost;
      if (this.g.canAfford(this.id, cost)) { this.placeTownhall(hero); return; }
      const need = this.player.res.wood < cost.wood ? 'wood' : 'stone';
      const cur = this.g.entities.get(hero.task.targetId);
      if (hero.task.type !== 'gather' || !cur || cur.res !== need) {
        const node = this.g.findNearestNode(need, hero.x, hero.y, 40);
        if (node) this.g.setTask(hero, { type: 'gather', targetId: node.id, res: need });
      }
      return;
    }

    // egyebkent a legszukosebb nyersanyagot termeli
    if (hero.task.type === 'idle' || hero.task.type === 'gather') {
      const res = this.scarcest();
      const cur = this.g.entities.get(hero.task.targetId);
      if (hero.task.type === 'idle' || !cur || cur.res !== res) {
        const home = this.home();
        const node = this.g.findNearestNode(res, home.x, home.y, 30);
        if (node) this.g.setTask(hero, { type: 'gather', targetId: node.id, res });
      }
    }
  }

  scarcest() {
    const r = this.player.res;
    let best = 'wood', bestV = Infinity;
    for (const k of ['wood', 'food', 'stone', 'gold']) {
      const weight = k === 'wood' ? 0.8 : k === 'food' ? 1.0 : 1.4;
      const v = r[k] * weight;
      if (v < bestV) { bestV = v; best = k; }
    }
    return best;
  }

  placeTownhall(hero) {
    const start = this.player.startTile;
    const spot = this.findSpot('townhall', start.x, start.y, 0, 10);
    if (!spot) return;
    const def = BUILDINGS.townhall;
    this.g.pay(this.id, def.cost);
    const b = this.g.createBuilding('townhall', this.id, spot.x, spot.y, false);
    if (!b) { this.g.refund(this.id, def.cost); return; }
    this.g.commandBuild([hero.id], b);
    const helpers = this.g.unitsOf(this.id, 'citizen').slice(0, 2);
    if (helpers.length) this.g.commandBuild(helpers.map((u) => u.id), b);
  }

  // -------------------------------------------------------------- epitkezes

  manageBuild() {
    const p = this.player;
    if (!this.g.townhallOf(this.id)) return;
    const pending = this.g.buildings.filter((b) => b.player === this.id && !b.built);
    if (pending.length >= 2) { this.assignBuilders(pending[0]); return; }

    const citizens = this.g.unitsOf(this.id, 'citizen').length;
    const jobless = this.g.units.filter(
      (u) => u.player === this.id && u.type === 'citizen' && !u.job
    ).length;
    const workplaces = this.g.buildings.filter((b) => b.player === this.id && b.built && b.def.work);
    const freeSlots = workplaces.reduce((a, b) => a + (this.g.workerCap(b) - b.workers.length), 0);
    // uj uzemet csak akkor kezdunk, ha tenyleg nincs hova tenni az embereket
    const needWork = jobless >= 1 && freeSlots <= 1;
    const CAP = { lumberjack: 3, hunter: 2, quarry: 2, field: 8, goldmine: 2, mine: 2 };
    const under = (t) => this.count(t) < CAP[t];

    // Ha telik a raktar, minden mast felfuggesztunk, es osszegyujtunk
    // a Raktarra — kulonben elkoltenenk a fat olcsobb epuletekre.
    const cap = this.g.storageCap(this.id);
    const nearFull = ['food', 'wood', 'stone', 'gold'].some((r) => p.res[r] > cap * 0.8);
    if (nearFull && this.count('storehouse') < 3) {
      const def = BUILDINGS.storehouse;
      if (!this.g.canAfford(this.id, def.cost)) { if (pending.length) this.assignBuilders(pending[0]); return; }
      const spot = this.findBuildingSpot('storehouse');
      if (spot) {
        this.g.pay(this.id, def.cost);
        const b = this.g.createBuilding('storehouse', this.id, spot.x, spot.y, false);
        if (b) { this.assignBuilders(b, 2); return; }
        this.g.refund(this.id, def.cost);
      }
    }

    const wants = [];
    if (this.count('house') === 0) wants.push('house');
    if (this.count('lumberjack') === 0) wants.push('lumberjack');
    if (this.count('hunter') === 0) wants.push('hunter');
    if (citizens >= 2 && this.count('quarry') === 0) wants.push('quarry');
    // a szantofold ingyenes: amennyi parcella jar, annyit tartunk
    if (citizens >= 2 && this.g.fieldsOf(this.id).length < this.g.fieldCapOf(this.id)) {
      wants.push('field');
    }
    if (p.citizenCap - citizens <= 1 && this.count('house') < this.cfg.houses) wants.push('house');
    if (needWork) {
      if (p.res.food < 250 && under('hunter')) wants.push('hunter');
      if (p.res.wood < 300 && under('lumberjack')) wants.push('lumberjack');
      if (p.res.stone < 200 && under('quarry')) wants.push('quarry');
      if (p.res.gold < 150 && under('goldmine')) wants.push('goldmine');
      if (under('lumberjack')) wants.push('lumberjack');
    }
    if (citizens >= 6 && this.count('goldmine') === 0) wants.push('goldmine');
    // feldolgozo uzemek, ha van mibol
    if (citizens >= 6 && this.count('mine') === 0) wants.push('mine');
    if (p.res.ore > 40 && this.count('smelter') === 0) wants.push('smelter');
    if (p.res.food > 260 && this.count('bakery') === 0) wants.push('bakery');
    if (p.res.food > 320 && this.count('loom') === 0) wants.push('loom');
    if (p.res.bread > 8 && this.count('bistro') === 0) wants.push('bistro');
    if (p.res.metal > 40 && this.count('restaurant') === 0) wants.push('restaurant');
    if (citizens >= 8 && this.count('tower') < 2 && p.res.stone > 160) wants.push('tower');
    if (this.count('house') < this.cfg.houses && p.citizenCap - citizens <= 3) wants.push('house');

    for (const type of wants) {
      const def = BUILDINGS[type];
      // a parcella-korlat az ellenfelre is vonatkozik
      if (def.farmland && this.g.fieldsOf(this.id).length >= this.g.fieldCapOf(this.id)) continue;
      if (!this.g.canAfford(this.id, def.cost)) continue;
      const spot = this.findBuildingSpot(type);
      if (!spot) continue;
      this.g.pay(this.id, def.cost);
      const b = this.g.createBuilding(type, this.id, spot.x, spot.y, false);
      if (!b) { this.g.refund(this.id, def.cost); continue; }
      this.assignBuilders(b, 2);
      return;
    }
    if (pending.length) this.assignBuilders(pending[0]);
  }

  // A termelo epuletek a nyersanyag melle, a tobbi a varoshaza kore kerul
  findBuildingSpot(type) {
    const def = BUILDINGS[type];
    const home = this.home();
    if (def.work && !def.work.self) {
      const node = this.pickResourceSpot(def.work.res, home);
      if (node) {
        const spot = this.findSpot(type, node.tx, node.ty, 2, 6);
        if (spot) return spot;
      }
    }
    return this.findSpot(type, Math.floor(home.x), Math.floor(home.y), 3, 20);
  }

  // Olyan lelohely, amit meg nem fed le sajat epulet
  pickResourceSpot(res, home) {
    let best = null, bestScore = -Infinity;
    for (const n of this.g.nodes) {
      if (n.res !== res || n.amount <= 0) continue;
      const d = Math.hypot(n.x - home.x, n.y - home.y);
      if (d > 34) continue;
      let covered = false;
      for (const b of this.g.buildings) {
        if (b.player !== this.id || !b.def.work || b.def.work.res !== res) continue;
        if (Math.hypot(b.x - n.x, b.y - n.y) < b.def.work.radius * 0.7) { covered = true; break; }
      }
      if (covered) continue;
      let density = 0;
      for (const o of this.g.nodes) {
        if (o.res === res && Math.hypot(o.x - n.x, o.y - n.y) < 6) density++;
      }
      const score = density * 3 - d;
      if (score > bestScore) { bestScore = score; best = n; }
    }
    return best;
  }

  findSpot(type, cx, cy, minR, maxR) {
    const def = BUILDINGS[type];
    const off = (def.size / 2) | 0;
    for (let r = minR; r <= maxR; r++) {
      const candidates = [];
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          candidates.push([cx + dx - off, cy + dy - off]);
        }
      }
      candidates.sort((a, b) => ((a[0] * 31 + a[1] * 17) % 97) - ((b[0] * 31 + b[1] * 17) % 97));
      for (const [x, y] of candidates) {
        if (this.g.canPlace(type, x, y, true, this.id) && this.hasClearance(x, y, def.size)) return { x, y };
      }
    }
    return null;
  }

  hasClearance(tx, ty, size) {
    let free = 0, total = 0;
    for (let x = tx - 1; x <= tx + size; x++) {
      for (const y of [ty - 1, ty + size]) {
        total++;
        if (this.g.isPassable(x, y)) free++;
      }
    }
    for (let y = ty; y < ty + size; y++) {
      for (const x of [tx - 1, tx + size]) {
        total++;
        if (this.g.isPassable(x, y)) free++;
      }
    }
    return free / total > 0.45;
  }

  assignBuilders(b, count = 2) {
    if (!b || (b.built && !b.upgrading)) return;
    const current = this.g.units.filter(
      (u) => u.player === this.id && u.task.type === 'build' && u.task.targetId === b.id
    ).length;
    if (current >= count) return;
    const builders = this.g.pickBuilders(this.id, b, count - current);
    if (builders.length) this.g.commandBuild(builders.map((u) => u.id), b);
  }

  manageUpgrade() {
    const p = this.player;
    const candidates = this.g.buildings.filter(
      (b) => b.player === this.id && b.built && !b.upgrading && b.level < b.def.levels.length
    );
    if (!candidates.length) return;
    // ha telik a raktar, eloszor arra kell a fa — nem fejlesztunk
    const cap = this.g.storageCap(this.id);
    const needStore = ['food', 'wood', 'stone', 'gold'].some((r) => p.res[r] > cap * 0.8)
      && this.count('storehouse') < 3;
    const priority = { townhall: 0, lumberjack: 1, quarry: 1, hunter: 1, goldmine: 1, field: 2, house: 3, tower: 4 };
    candidates.sort((a, b) => (priority[a.type] ?? 5) - (priority[b.type] ?? 5));
    for (const b of candidates) {
      const lv = b.def.levels[b.level];
      if (!this.g.canAfford(this.id, lv.cost)) continue;
      if (p.res.food - (lv.cost.food || 0) < 60 && b.type !== 'townhall') continue;
      if (needStore && p.res.wood - (lv.cost.wood || 0) < 110) continue;
      this.g.startUpgrade(b);
      return;
    }
  }

  // Bevetjuk az ures foldeket (eloszor buzaval, mert az gyors es szaporodik)
  manageFields() {
    const p = this.player;
    for (const b of this.g.buildings) {
      if (b.player !== this.id || !b.def.farmland || !b.built || b.crop) continue;
      const crop = p.res.cornSeed > 3 && Math.random() < 0.3 ? 'corn' : 'wheat';
      if (p.res[CROPS[crop].seed] >= 1) this.g.plantField(b, crop);
      else if (p.res.wheatSeed >= 1) this.g.plantField(b, 'wheat');
    }
  }

  // Az uzemek gyartosorait folyamatosan feltoltjuk azzal, amire van alapanyag.
  manageCraft() {
    for (const b of this.g.buildings) {
      if (b.player !== this.id || !b.built || !b.def.recipes) continue;
      if (b.craftQueue.length >= b.slots) continue;
      if (b.slots < 4 && b.craftQueue.length >= b.slots) this.g.unlockSlot(b);
      // eloszor a dragabb (aranyat hozo) receptet probaljuk
      const options = [...b.def.recipes].sort((r1, r2) => this.recipeValue(r2) - this.recipeValue(r1));
      for (const r of options) {
        if (!this.g.canAfford(this.id, r.in)) continue;
        // ne egyuk meg a keszletet: hagyjunk tartalekot
        const p = this.player;
        if (r.in.food && p.res.food - r.in.food * 2 < 80) continue;
        if (r.in.wood && p.res.wood - r.in.wood * 2 < 60) continue;
        if (this.g.queueCraft(b, r.key)) break;
      }
      if (b.craftQueue.length >= b.slots && b.slots < 5) this.g.unlockSlot(b);
    }
  }

  recipeValue(r) {
    return r.out === 'gold' ? r.amount : r.amount * 25;
  }

  // ------------------------------------------------------------- katonasag

  manageTraining() {
    const hall = this.g.townhallOf(this.id);
    if (!hall) return;
    const p = this.player;
    if (this.army().length >= this.cfg.armyCap) return;
    if (hall.queue.length >= 2) return;
    if (p.citizens < 3) return; // eloszor gazdasag
    const lv = this.g.lvl(hall);
    const options = [...(lv.trains || [])].sort((a, b) => this.value(b) - this.value(a));
    for (const type of options) {
      const cost = UNITS[type].cost;
      if ((cost.food || 0) > p.res.food - 40) continue;
      if (this.g.train(hall, type)) return;
    }
  }

  value(type) {
    const d = UNITS[type];
    return d.hp * 0.4 + d.atk * 6;
  }

  manageArmy() {
    const army = this.army();
    const home = this.home();

    const intruder = this.g.findEnemyNear(this.id, home.x, home.y, 18, false);
    if (intruder) {
      for (const u of army) {
        const cur = this.g.entities.get(u.task.targetId);
        if (u.task.type === 'attack' && cur && !cur.dead) continue;
        this.g.commandAttack([u.id], intruder);
      }
      return;
    }

    // bekes modban sosem indul tamadas, csak a sajat bazist vedi
    if (this.g.peaceful) return;

    if (!this.attacking && army.length >= this.waveSize && this.t > this.cfg.firstAttack) {
      this.attacking = true;
      this.attackTarget = this.pickTarget();
    }

    if (this.attacking) {
      let target = this.attackTarget && this.g.entities.get(this.attackTarget.id);
      if (!target || target.dead) { target = this.pickTarget(); this.attackTarget = target; }
      if (!target) { this.attacking = false; return; }
      for (const u of army) {
        const cur = this.g.entities.get(u.task.targetId);
        if (u.task.type === 'attack' && cur && !cur.dead) continue;
        this.g.setTask(u, { type: 'attackMove' });
        this.g.moveUnitTo(u, target.x, target.y);
      }
      if (army.length <= 1) {
        this.attacking = false;
        this.waveSize = Math.min(this.cfg.armyCap, this.waveSize + this.cfg.waveGrow);
      }
    }
    // beke idejen a katonak maguktol adot szednek (a motor intezi)
  }

  pickTarget() {
    const enemy = 1 - this.id;
    const home = this.home();
    const buildings = this.g.buildings.filter((b) => b.player === enemy);
    if (!buildings.length) {
      const units = this.g.units.filter((u) => u.player === enemy);
      return units.length ? units[0] : null;
    }
    buildings.sort((a, b) => {
      const pa = a.type === 'townhall' ? -25 : 0;
      const pb = b.type === 'townhall' ? -25 : 0;
      return (Math.hypot(a.x - home.x, a.y - home.y) + pa) - (Math.hypot(b.x - home.x, b.y - home.y) + pb);
    });
    return buildings[0];
  }
}
