const results = [];

function equal(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function check(name, run) {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "width:1200px;height:800px";
  try {
    const loaded = new Promise(resolve => iframe.addEventListener("load", resolve, {once:true}));
    iframe.src = "../index.html";
    document.body.append(iframe);
    await loaded;
    await run(iframe.contentWindow, iframe);
    results.push("PASS " + name);
  } catch (error) {
    results.push("FAIL " + name + "\n" + error.stack);
  } finally {
    iframe.remove();
  }
}

function game(win, seed=42) {
  const doc = win.document;
  const get = id => doc.getElementById(id);
  const numbers = () => [...doc.querySelectorAll(".hotspot")].map(el => Number(el.textContent));
  const select = (id, value) => {
    get(id).value = value;
    get(id).dispatchEvent(new win.Event("change"));
  };
  const action = text => {
    const button = [...doc.querySelectorAll(".actions button")].find(el => el.textContent === text);
    if (!button) throw new Error("Missing action: " + text);
    button.click();
  };
  win.Math.random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  win.confirm = () => true;
  return {
    doc, get, numbers, select, action,
    scores: () => [Number(get("ts").textContent), Number(get("ss").textContent)],
    door: number => doc.querySelectorAll(".hotspot")[numbers().indexOf(number)].click(),
    decorationOwners: () => [...doc.querySelectorAll(".ornament")].map(el => el.classList[1]),
    next: () => Number(get("nextDoor").textContent),
  };
}

function fullGame(win, level, award) {
  const g = game(win);
  g.select("level", level);
  const expected = win.eval(`BANK.filter(task => task[0] === "${level}").map(task => task[2])`);
  equal(expected.length, 24);
  const seen = [];
  for (let number = 1; number <= 24; number++) {
    equal(g.next(), number);
    g.door(number === 24 ? 23 : number + 1);
    equal(g.get("modal").hidden, true);
    equal(Number(g.get("doors").textContent), number - 1);
    equal(g.get("turn").textContent, number % 2 ? "Teacher's turn" : "Student's turn");
    g.door(number);
    equal(g.get("modal").hidden, false);
    equal(g.doc.querySelector(".type").textContent.endsWith(` · ${level} · Door ${number}`), true);
    seen.push(g.doc.querySelector("#dialog h2").textContent);
    equal(Boolean(g.doc.querySelector(".teacherNotes")), number % 2 === 1);
    if (number === 1) {
      g.action("Cancel — keep door closed");
      equal(g.get("modal").hidden, true);
      equal(g.next(), 1);
      g.door(1);
      seen[0] = g.doc.querySelector("#dialog h2").textContent;
    }
    const actions = [...g.doc.querySelectorAll(".actions button")];
    const accepted = actions.find(button => button.textContent === "Accepted");
    const noAward = actions.find(button => /No decoration|Declined|no reward/.test(button.textContent));
    const awardButton = actions.find(button => button.classList.contains("award") && !button.disabled);
    if (accepted?.disabled) {
      const previousScores = g.scores();
      accepted.click();
      equal(g.scores(), previousScores);
      equal(g.next(), number);
    }
    const choice = award && awardButton ? awardButton : noAward || actions[0];
    choice.click();
    equal(Number(g.get("doors").textContent), number);
    equal(g.doc.querySelectorAll(".ornament").length, g.scores().reduce((a,b) => a+b));
    equal(g.get("modal").hidden, number !== 24);
  }
  equal(seen.sort(), expected.sort());
  equal(g.doc.querySelector(".finalTitle").textContent.includes("Grand Finale"), true);
  equal(g.get("finish").querySelector("p").textContent, "24 of 24 doors opened");
  g.action("See our decorated tree");
  equal(g.get("modal").hidden, true);
  equal([...g.doc.querySelectorAll(".hotspot")].every(el => el.disabled), true);
  g.get("new").click();
  equal(g.scores(), [0,0]);
  equal(g.next(), 1);
  equal(g.get("doors").textContent, "0");
}

function luckyCard(win, type, decorations) {
  const g = game(win);
  const level = win.eval(`BANK.find(task => task[5] === "${type}")[0]`);
  g.select("level", level);
  // Seed the previous awards and leave one Lucky card so each outcome is reproducible.
  win.eval(`state.used = BANK.filter(task => task[5] !== "${type}");
    ${JSON.stringify(decorations)}.forEach(addOrnament)`);
  g.door(1);
  return g;
}

async function main() {
  await check("B1: 24 unique cards in door order, alternating turns and teacher notes", win => fullGame(win, "B1", false));
  await check("B2: 24 unique cards in door order, alternating turns and teacher notes", win => fullGame(win, "B2", false));
  await check("B1: complete game with awards and automatic finale", win => fullGame(win, "B1", true));
  await check("B2: complete game with awards and automatic finale", win => fullGame(win, "B2", true));

  await check("Shuffled permutations and Door 24 fixed to the Festive Food Table wreath", win => {
    const g = game(win);
    const sorted = Array.from({length:24}, (_, index) => index + 1);
    const orders = [];
    for (let i = 0; i < 6; i++) {
      g.select("theme", "village");
      g.get("new").click();
      const village = g.numbers();
      equal([...village].sort((a,b) => a-b), sorted);
      orders.push(village.join(","));
      for (const theme of ["winter", "workshop"]) {
        g.select("theme", theme);
        equal(g.numbers(), village);
      }
      g.select("theme", "food");
      const expected = [...village];
      const original = expected.indexOf(24);
      [expected[7], expected[original]] = [expected[original], expected[7]];
      equal(g.numbers(), expected);
      const wreath = g.doc.querySelectorAll(".hotspot")[7];
      equal([wreath.textContent, wreath.style.left, wreath.style.top], ["24", "68.75%", "44.64%"]);
      g.select("theme", "village");
      equal(g.numbers(), village);
    }
    equal(new Set(orders).size, orders.length);
  });

  await check("Awards, declined reset, level rollback, and fresh game", win => {
    const g = game(win);
    g.select("level", "B2");
    g.door(1);
    g.action("Award 1 decoration");
    equal(g.scores(), [1,0]);
    equal(g.decorationOwners(), ["teacher"]);
    g.door(2);
    equal(g.get("turn").textContent, "Student's turn");
    g.doc.querySelector(".modalClose").click();
    equal(g.next(), 2);
    win.confirm = () => false;
    g.select("level", "B1");
    equal(g.get("level").value, "B2");
    g.get("new").click();
    equal(g.scores(), [1,0]);
    equal(g.next(), 2);
    win.confirm = () => true;
    g.get("new").click();
    equal(g.scores(), [0,0]);
    equal(g.decorationOwners(), []);
    equal(g.next(), 1);
    equal(g.get("turn").textContent, "Teacher's turn");
    equal(g.get("doors").textContent, "0");
    equal(g.get("modal").hidden, true);
    equal(g.doc.querySelectorAll(".hotspot:disabled").length, 0);
  });

  await check("Lucky Door transfer and trade retain existing ornament slots", win => {
    for (const [type, start, owners, scores] of [
      ["transfer1", [1], ["teacher"], [1,0]],
      ["trade2", [0,1,1], ["student","teacher","teacher"], [2,1]],
    ]) {
      const g = luckyCard(win, type, start);
      const positions = () => [...g.doc.querySelectorAll(".ornament")].map(el => el.style.cssText);
      const before = positions();
      g.action("Accepted");
      equal(g.decorationOwners(), owners);
      equal(g.scores(), scores);
      equal(positions(), before);
      equal(g.next(), 2);
    }
  });

  await check("Unavailable Lucky Door transfers can be declined", win => {
    for (const [type, start, scores] of [
      ["transfer1", [], [0,0]],
      ["trade2", [1,1], [0,2]],
    ]) {
      const g = luckyCard(win, type, start);
      equal(g.doc.querySelector(".actions .award").disabled, true);
      g.action("Accepted");
      equal(g.scores(), scores);
      equal(g.next(), 1);
      g.action("Declined / no decoration");
      equal(g.scores(), scores);
      equal(g.next(), 2);
    }
  });

  await check("Lucky Door reward, gift, decline, and gamble outcomes", win => {
    for (const [type, action, random, scores] of [
      ["both", "Accepted", 0, [1,1]],
      ["both", "Declined / no decoration", 0, [0,0]],
      ["opponentgift", "They like it (+1 to opponent)", 0, [0,1]],
      ["opponentgift", "They don't like it (no reward)", 0, [0,0]],
      ["opponentchallenge", "Opponent succeeds", 0, [0,1]],
      ["opponentchallenge", "Opponent fails", 0, [1,0]],
      ["gamble", "Guaranteed +1", 0, [1,0]],
      ["gamble", "Gamble 50/50", 0, [3,0]],
      ["gamble", "Gamble 50/50", 0.75, [0,0]],
    ]) {
      const g = luckyCard(win, type, []);
      win.Math.random = () => random;
      win.alert = () => {};
      g.action(action);
      equal(g.scores(), scores);
      equal(g.decorationOwners().length, scores[0]+scores[1]);
      equal(g.next(), 2);
    }
  });

  await check("Early finale reports partial progress and can start a new game", win => {
    const g = game(win);
    g.get("end").click();
    equal(g.get("footerNext").textContent, "Session finished");
    equal(g.get("finish").querySelector("p").textContent, "0 of 24 doors opened");
    g.action("New game");
    equal(g.next(), 1);
    equal(g.get("modal").hidden, true);
  });

  try {
    await fetch("/results", {method:"POST", body:JSON.stringify(results)});
  } catch (error) {
    document.body.textContent = results.join("\n") + error;
  }
}
main();
