const results = [];
const pictures = [
  ["B1", "The Christmas Disaster", "b1-the-christmas-disaster.webp", 1536, 1024],
  ["B1", "The Wrong Delivery", "b1-the-wrong-delivery.webp", 1536, 1024],
  ["B2", "Something Is Suspicious", "b2-something-is-suspicious.webp", 1536, 1024],
  ["B2", "The Festive Video Call", "b2-the-festive-video-call.webp", 1448, 1086],
  ["C1", "The Unspoken Office Conflict", "c1-the-unspoken-office-conflict.webp", 1670, 941],
  ["C1", "The Problem Nobody Is Mentioning", "c1-the-problem-nobody-is-mentioning.webp", 1672, 941],
];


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
  win.alert = () => {};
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
  equal(new Set(expected).size, 24);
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
    const title = g.doc.querySelector("#dialog h2").textContent;
    seen.push(title);
    const picture = pictures.find(([cardLevel, cardTitle]) => cardLevel === level && cardTitle === title);
    equal(g.doc.querySelector("#dialog img")?.getAttribute("src"),
      picture ? "images/challenges/" + picture[2] : undefined);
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

function c1Card(win, title, {turn = 0, decorations = []} = {}) {
  const g = game(win);
  g.select("level", "C1");
  // Isolate the named card while exercising the normal door and action handlers.
  win.eval(`state.turn = ${turn};
    state.used = BANK.filter(task => task[2] !== ${JSON.stringify(title)});
    ${JSON.stringify(decorations)}.forEach(addOrnament)`);
  g.door(1);
  equal(g.doc.querySelector("#dialog h2").textContent, title);
  return g;
}

async function main() {
  await check("B1: 24 unique cards in door order, alternating turns and teacher notes", win => fullGame(win, "B1", false));
  await check("B2: 24 unique cards in door order, alternating turns and teacher notes", win => fullGame(win, "B2", false));
  await check("B1: complete game with awards and automatic finale", win => fullGame(win, "B1", true));
  await check("B2: complete game with awards and automatic finale", win => fullGame(win, "B2", true));
  await check("C1: 24 unique cards and automatic finale without discretionary awards", win => fullGame(win, "C1", false));
  await check("C1: complete game with awards and automatic finale", win => fullGame(win, "C1", true));

  for (const [width, height] of [[1200, 800], [568, 320]]) {
    await check(`All six picture cards load and remain playable at ${width} × ${height}`, async (win, iframe) => {
      iframe.style.width = width + "px";
      iframe.style.height = height + "px";
      for (const [level, title, filename, imageWidth, imageHeight] of pictures) {
        const g = game(win);
        g.select("level", level);
        const cardMatch = `task[0] === ${JSON.stringify(level)} && task[2] === ${JSON.stringify(title)}`;
        const [, category, , prompt, guidance] = win.eval(`BANK.find(task => ${cardMatch})`);
        equal(category, "picture");
        for (const turn of [0, 1]) {
          g.get("new").click();
          win.eval(`state.turn = ${turn}; state.used = BANK.filter(task => !(${cardMatch}))`);
          g.door(1);
          const dialog = g.get("dialog");
          const question = dialog.querySelector(".question");
          const image = dialog.querySelector("img");
          equal(dialog.querySelector("h2").textContent, title);
          equal(question.textContent, prompt);
          equal(dialog.querySelector(".teacherNotes > div")?.textContent, turn === 0 ? guidance : undefined);
          equal(image.getAttribute("src"), "images/challenges/" + filename);
          equal(Boolean(image.alt.trim()), true);
          await image.decode();
          equal([image.naturalWidth, image.naturalHeight], [imageWidth, imageHeight]);

          const bounds = dialog.getBoundingClientRect();
          const picture = image.getBoundingClientRect();
          const instructions = question.getBoundingClientRect();
          equal(picture.width >= (width === 568 ? 200 : 400), true);
          equal(Math.abs(picture.width / picture.height - imageWidth / imageHeight) < 0.01, true);
          equal(picture.left >= bounds.left && picture.right <= bounds.right, true);
          equal(picture.top >= bounds.top && picture.bottom <= bounds.bottom, true);
          equal(instructions.bottom <= bounds.bottom, true);
          equal(width === 568 ? picture.right <= instructions.left : picture.bottom <= instructions.top, true);
          equal(dialog.scrollWidth <= dialog.clientWidth, true);

          const award = dialog.querySelector(".actions .award");
          award.scrollIntoView({block:"nearest"});
          const button = award.getBoundingClientRect();
          equal(g.doc.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2) === award, true);
          g.action("Award 1 decoration");
          equal(g.next(), 2);
          equal(g.scores(), turn === 0 ? [1,0] : [0,1]);
        }
      }
    });
  }

  await check("C1: exact approved wording of all three revised prompts", win => {
    for (const [title, prompt] of [
      ["The Future Christmas Taboo", "Explain all THREE of these concepts to your opponent without using the forbidden words.\n\n1. DIGITAL IMMORTALITY — forbidden: death, forever, computer, consciousness.\n2. ARTIFICIAL NOSTALGIA — forbidden: past, memory, fake, emotion.\n3. VIRTUAL FAMILY REUNION — forbidden: online, relatives, meeting, screen.\n\nYour opponent must identify each concept."],
      ["The Christmas Investment Pitch", "Your opponent is considering whether to give you one of their Christmas decorations.\n\nYou must convince them that giving you the decoration would be a worthwhile investment.\n\nChoose one strategy:\n\nA. Present a logical argument about future returns.\nB. Appeal to their generosity and long-term reputation.\nC. Offer a creative benefit that costs you no decorations.\n\nMake your case. Your opponent decides whether to transfer one decoration to you."],
      ["Christmas, But Make It Precise", "Explain these three expressions to your opponent, using the hints to help you. Your opponent must identify each expression.\n\n1. SENTIMENTAL VALUE\n\nHint: Why might an old, inexpensive object be more important to someone than a new, expensive one?\n\n2. CULTURAL APPROPRIATION\n\nHint: Think about people using traditions or symbols from another culture without understanding their meaning or history.\n\n3. GENERATIONAL DIVIDE\n\nHint: Think about disagreements between grandparents, parents and younger people about traditions, technology or lifestyle."],
    ]) {
      const g = c1Card(win, title);
      equal(g.doc.querySelector(".question").textContent, prompt);
    }
  });

  await check("C1: expanded teacher guidance is formatted and only shown on teacher turns", win => {
    for (const [title, expectedLines] of [
      ["The Christmas Headline Test", [
        "- Headline A / AI gifts: Assumption: people prefer convenience to personal effort. Evidence: gift-buying surveys, purchasing trends.",
        "- Headline B / old traditions return: Assumption: younger generations increasingly value tradition. Evidence: participation across age groups over time.",
        "- Headline C / virtual tourism: Assumption: digital experiences can replace physical travel. Evidence: travel statistics, consumer behaviour.",
        "- Is this a temporary trend or a long-term change?",
      ]],
      ["A Christmas Gift With No Price Tag", [
        "- A balanced position: A gift can be expensive and thoughtful. The recipient's circumstances may matter more than its price.",
        "Examples to offer if the discussion stalls: a handmade photo album, paying for someone's course, organizing a family reunion, replacing an essential broken appliance.",
        "Optional teacher question: Can you think of a gift that costs nothing but would mean a great deal to someone?",
      ]],
    ]) {
      const teacher = c1Card(win, title);
      const notes = teacher.doc.querySelector(".teacherNotes > div");
      equal(win.getComputedStyle(notes).whiteSpace, "pre-line");
      const lines = notes.textContent.split("\n");
      for (const line of expectedLines) equal(lines.includes(line), true);

      const student = c1Card(win, title, {turn: 1});
      equal(student.doc.querySelector(".teacherNotes"), null);
      for (const line of expectedLines) equal(student.get("dialog").textContent.includes(line), false);
    }
  });

  await check("C1: Investment Pitch transfers an existing decoration only on acceptance", win => {
    const title = "The Christmas Investment Pitch";
    for (const turn of [0, 1]) {
      const opponent = 1 - turn;
      const g = c1Card(win, title, {turn, decorations: [opponent]});
      equal(g.doc.querySelector(".actions .award").disabled, false);
      const position = g.doc.querySelector(".ornament").style.cssText;
      g.action("Accepted");
      equal(g.scores(), turn === 0 ? [1,0] : [0,1]);
      equal(g.decorationOwners(), [turn === 0 ? "teacher" : "student"]);
      equal(g.doc.querySelector(".ornament").style.cssText, position);
      equal(g.next(), 2);
    }
    const declined = c1Card(win, title, {decorations: [1]});
    declined.action("Declined / no decoration");
    equal(declined.scores(), [0,1]);
    equal(declined.next(), 2);

    const unavailable = c1Card(win, title, {decorations: [0]});
    equal(unavailable.doc.querySelector(".actions .award").disabled, true);
    unavailable.action("Accepted");
    equal(unavailable.scores(), [1,0]);
    equal(unavailable.next(), 1);
    unavailable.action("Declined / no decoration");
    equal(unavailable.scores(), [1,0]);
    equal(unavailable.next(), 2);
  });

  await check("C1: Christmas Generosity awards one decoration per player only on acceptance", win => {
    const title = "The Case for Christmas Generosity";
    for (const turn of [0, 1]) {
      const g = c1Card(win, title, {turn});
      g.action("Accepted");
      equal(g.scores(), [1,1]);
      equal(g.decorationOwners(), ["teacher", "student"]);
      equal(g.next(), 2);
    }
    const declined = c1Card(win, title);
    declined.action("Declined / no decoration");
    equal(declined.scores(), [0,0]);
    equal(declined.next(), 2);
  });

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
