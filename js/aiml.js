/*
  A small AIML 2.0 interpreter: reads a brain file (assets/chat/arx.aiml), finds
  the pattern that fits what was said and fills in its template. Nothing smart.

  Supports: $ # _ word ^ * in patterns, <that>, <random>, <condition>, <srai>,
  <star>, <get>/<set>, <think>, <person>, <br>, <split>, <image> and <oob>.
*/

const pick = (list) => list[(Math.random() * list.length) | 0];

/* ---------------------------------------------------------------------- */
/* What people type → what patterns are written in                          */
/* ---------------------------------------------------------------------- */

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/g;

const SHORTHAND = Object.fromEntries(
  `u=YOU|r=ARE|ya=YOU|im=I AM|ive=I HAVE|ill=I WILL|id=I WOULD|youre=YOU ARE|youve=YOU HAVE|whats=WHAT IS|wat=WHAT|wut=WHAT|waat=WHAT|whos=WHO IS
  |wheres=WHERE IS|hows=HOW IS|whens=WHEN IS|thats=THAT IS|its=IT IS|hes=HE IS|shes=SHE IS|arent=ARE NOT|isnt=IS NOT|dont=DO NOT|didnt=DID NOT
  |doesnt=DOES NOT|cannot=CANT|wanna=WANT TO|wana=WANT TO|gonna=GOING TO|gotta=HAVE TO|lemme=LET ME|gimme=GIVE ME|hbu=HOW ABOUT YOU|wbu=HOW ABOUT YOU
  |wyd=WHAT ARE YOU DOING|wydrn=WHAT ARE YOU DOING|hru=HOW ARE YOU|wassup=WHAT IS UP|whatsup=WHAT IS UP|wsup=WHAT IS UP|ily=I LOVE YOU|ilysm=I LOVE YOU|luv=LOVE
  |gm=GOOD MORNING|gn=GOOD NIGHT|goodnight=GOOD NIGHT|nini=GOOD NIGHT|brb=BYE|cya=BYE|gtg=BYE|byebye=BYE|ty=THANK YOU|tysm=THANK YOU
  |thx=THANKS|tnx=THANKS|pls=PLEASE|plz=PLEASE|k=OK|kk=OK|okay=OK|okie=OK|oki=OK|okii=OK|alright=OK|sure=SURE|yea=YES|yeah=YES|yep=YES|yup=YES|yush=YES
  |yee=YES|ye=YES|yas=YES|yass=YES|yess=YES|yuh=YES|ofc=YES|nah=NO|nope=NO|nuh=NO|noo=NO|lmfao=LMAO|rofl=LMAO|lel=LOL|hai=HI|hii=HI|heyo=HEY|heya=HEY
  |hiya=HI|ello=HELLO|helo=HELLO|hallo=HELLO|henlo=HELLO|yoo=YO|doggo=DOG|doge=DOG|doggy=DOG|pupper=PUPPY|pup=PUPPY|kitty=CAT|kitten=CAT|kot=CAT|derg=DRAGON
  |fav=FAVORITE|favourite=FAVORITE|bf=BOYFRIEND|gf=GIRLFRIEND|sona=FURSONA|idc=I DO NOT CARE|dunno=I DO NOT KNOW|idek=IDK|nvm=NEVERMIND|srry=SORRY|sry=SORRY
  |bruh=WHAT|bro=|dude=|man=|cus=BECAUSE|cuz=BECAUSE|coz=BECAUSE|gtavi=GTA 6|gta6=GTA 6|mgs=METAL GEAR|n64=N64|re4=RESIDENT EVIL|botw=NINTENDO|zelda=NINTENDO
  |mario=NINTENDO|gpt=CHATGPT|openai=CHATGPT|llm=CHATGPT|winxp=WINDOWS XP|picrel=PICTURE|photo=PICTURE|pfp=PICTURE|kisses=KISS|cuddling=CUDDLE
  |hugging=HUG|stfu=SHUT UP|fck=FUCK|fuk=FUCK|fking=FUCKING|stupit=STUPID|retweet=TWITTER|x3c=X3|nsfl=NSFW|ttyl=BYE|afk=BYE|eepi=EEPY|memes=MEME|jokes=JOKE
  |stories=STORY|4chin=4CHAN|mangoes=MANGO|mangos=MANGO|furrys=FURRIES`
    .replace(/\s*\n\s*/g, "")
    .split("|")
    .map((pair) => [pair.slice(0, pair.indexOf("=")).toUpperCase(), pair.slice(pair.indexOf("=") + 1)])
);

// "ur" is "your" before these, "you are" before everything else
const OWNED =
  /^(NAME|REAL|FACE|MOM|MUM|DAD|WEBSITE|SITE|PAGE|FAVORITE|FAV|TAIL|PAWS?|EARS?|NOSE|NUMBER|PHONE|ADDRESS|JOB|BIRTHDAY|MUSIC|FURSONA|SONA|RATING|FEET|BUTT|CODE|BRAIN|FRIENDS?|BOYFRIEND|GIRLFRIEND|BF|GF|DAY|GAMES?|SPECIES|AGE|TYPE|DISCORD|TELEGRAM|TWITTER|ART|OPINION|SECRET|LIFE|HOUSE|PS5|WII)$/;
// and people write "your" for "you are" before these
const MEANT = /^(CUTE|GAY|HOT|STUPID|DUMB|FUNNY|WEIRD|COOL|UGLY|BORING|ANNOYING|SILLY|SMART|OLD|FAT|CRINGE|BAD|AWESOME|A|AN|THE|SO|NOT|WELCOME)$/;

const LAUGHS = [
  [/^(W?A*H+A+){2,}H*$/, "HAHA"],
  [/^(H+E+){2,}H*$|^HEH$/, "HEHE"],
  [/^X+D+$/, "XD"],
  [/^L+O+L+$/, "LOL"],
  [/^L+M+A+O+$/, "LMAO"],
  [/^O+M+F*G+A*$/, "OMG"],
  [/^A+W+O{2,}$/, "AWOO"],
];

/* ---------------------------------------------------------------------- */

export class Brain {
  constructor(xml) {
    this.vars = {};
    this.that = "";
    this.words = new Set(Object.keys(SHORTHAND));
    this.urgent = new Map(); // patterns that must never be missed
    this.withThat = new Map(); // patterns that answer the bot's own last line
    this.plain = new Map();
    this.used = new Map();
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    const broken = doc.querySelector("parsererror");
    if (broken) throw new Error(broken.textContent.slice(0, 200));
    for (const category of doc.querySelectorAll("category")) {
      const text = (tag) => category.querySelector(`:scope > ${tag}`)?.textContent.trim().split(/\s+/);
      const pattern = text("pattern");
      const that = text("that");
      const template = category.querySelector(":scope > template");
      for (const word of pattern) if (/^\$?\w/.test(word)) this.words.add(word.replace("$", ""));
      const serious = /XSERIOUS/.test(template.textContent);
      const tree = serious && pattern[0] === "#" ? this.urgent : that ? this.withThat : this.plain;
      let node = tree;
      for (const word of that ? [...pattern, "<THAT>", ...that] : pattern) {
        if (!node.has(word)) node.set(word, new Map());
        node = node.get(word);
      }
      node.template = template;
      node.pattern = pattern.join(" ");
    }
    this.size = doc.querySelectorAll("template li, category").length;
  }

  // "Hiiii ur so CUTE!!" → ["HI", "YOU", "ARE", "SO", "CUTE"]
  words_(text) {
    const raw = text
      .toUpperCase()
      .replace(/['’`]/g, "")
      .replace(CJK, " $& ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => {
        for (const [shape, plain] of LAUGHS) if (shape.test(word)) return plain;
        if (this.words.has(word) || !/(.)\1/.test(word)) return word;
        const two = word.replace(/(.)\1{2,}/g, "$1$1");
        const one = word.replace(/(.)\1+/g, "$1");
        const end = word.replace(/(.)\1+$/, "$1");
        return [two, end, one].find((guess) => this.words.has(guess)) || two; // goooood, goodnightt, heyyyy
      });
    return raw
      .flatMap((word, i) => {
        const next = raw[i + 1] || "";
        if (word === "UR") return OWNED.test(next) ? ["YOUR"] : ["YOU", "ARE"];
        if (word === "YOUR" && MEANT.test(next)) return ["YOU", "ARE"];
        if (word === "UH" && raw[i - 1] === "NUH") return [];
        if (word === "YA" && raw.length === 1) return ["YES"];
        const long = SHORTHAND[word];
        // "bro what" loses the bro, "bro" alone stays
        return long === undefined || (long === "" && raw.length === 1) ? [word] : long.split(" ").filter(Boolean);
      })
      .slice(0, 60);
  }

  // Depth-first through the tree, trying the strongest kind of step first.
  find(tree, words) {
    const walk = (node, i, stars) => {
      if (i === words.length) {
        if (node.template) return { node, stars };
        for (const any of ["#", "^"]) {
          const end = node.get(any) && walk(node.get(any), i, [...stars, ""]);
          if (end) return end;
        }
        return null;
      }
      const word = words[i];
      const spread = (sign, least) => {
        const next = node.get(sign);
        if (!next) return null;
        for (let n = least; i + n <= words.length; n++) {
          if (n && words[i + n - 1] === "<THAT>") break;
          const end = walk(next, i + n, [...stars, words.slice(i, i + n).join(" ")]);
          if (end) return end;
        }
        return null;
      };
      const step = (key) => (node.has(key) ? walk(node.get(key), i + 1, stars) : null);
      return step(`$${word}`) || spread("#", 0) || spread("_", 1) || step(word) || spread("^", 0) || spread("*", 1);
    };
    return walk(tree, 0, []);
  }

  match(words, that = this.that) {
    const urgent = this.find(this.urgent, words);
    if (urgent) return urgent;
    const reply = that && this.find(this.withThat, [...words, "<THAT>", ...that.split(" ")]);
    if (reply && reply.node.pattern !== "*") return reply;
    const plain = this.find(this.plain, words);
    const changesSubject = /^[#$]/.test(plain?.node.pattern || "") || /^(WHO|WHAT|WHERE|WHEN|WHY|HOW|ARE|DO|DID|CAN|IS|WILL|WOULD|COULD|SHOULD|HI|HELLO|HEY|BYE)$/.test(words[0]);
    return reply && !changesSubject ? reply : plain;
  }

  // → { posts: [{ text, image }], acts: [], fallback, serious } or null
  respond(text) {
    const words = this.words_(text);
    if (!words.length) return null;
    const out = { posts: [{ text: "", image: "" }], acts: [], pattern: "", serious: false };
    this.answer(words, out, 0);
    out.fallback = out.pattern === "*";
    for (const post of out.posts) post.text = post.text.replace(/[ \t]*\n[ \t]*/g, "\n").trim();
    out.posts = out.posts.filter((post) => post.text || post.image);
    return out;
  }

  // what the bot said last, for <that>
  remember(text) {
    this.that = this.words_(text.trim().split("\n").pop() || "").join(" ");
  }

  answer(words, out, depth) {
    const found = depth < 12 && this.match(words, depth ? "" : this.that);
    if (!found) return;
    out.pattern ||= found.node.pattern;
    if (/^XSERIOUS/.test(found.node.pattern)) out.serious = true;
    this.fill(found.node.template, out, { stars: found.stars, depth });
  }

  choose(random) {
    const lines = [...random.children];
    const used = this.used.get(random) || [];
    const line = pick(lines.filter((li) => !used.includes(li)));
    used.push(line);
    if (used.length > lines.length * 0.6 || used.length >= lines.length) used.shift();
    this.used.set(random, used);
    return line;
  }

  text(node, scope) {
    const out = { posts: [{ text: "", image: "" }], acts: [], pattern: "-" };
    this.fill(node, out, scope);
    return out.posts.map((post) => post.text).join(" ").replace(/\s+/g, " ").trim();
  }

  fill(node, out, scope) {
    const post = () => out.posts[out.posts.length - 1];
    const write = (text) => {
      if (post().image && post().text && text.trim() && !post().text.endsWith("\n")) post().text += "\n";
      post().text += text;
    };
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const text = child.data.replace(/\s+/g, " ");
        if (text !== " " || post().text) write(stretch(text));
        continue;
      }
      if (child.nodeType !== 1) continue;
      const name = child.getAttribute("name");
      switch (child.tagName) {
        case "br":
          post().text += "\n";
          break;
        case "split":
          out.posts.push({ text: "", image: "" });
          break;
        case "star":
          write(casual(scope.stars[(child.getAttribute("index") || 1) - 1] || ""));
          break;
        case "person":
          write(casual(swap(this.raw(child, scope))));
          break;
        case "random":
          this.fill(this.choose(child), out, scope);
          break;
        case "srai":
          this.answer(this.raw(child, scope).split(" ").filter(Boolean), out, scope.depth + 1);
          break;
        case "get":
          write(this.vars[name] || "");
          break;
        case "set":
          write((this.vars[name] = this.text(child, scope)));
          break;
        case "think":
          this.text(child, scope);
          break;
        case "condition": {
          const has = this.vars[name];
          const li = [...child.children].find((li) => {
            const value = li.getAttribute("value");
            return value === null || (value === "*" ? has : has === value);
          });
          if (li) this.fill(li, out, scope);
          break;
        }
        case "image":
          if (post().image) out.posts.push({ text: "", image: "" });
          post().image = this.text(child, scope);
          break;
        case "oob":
          out.acts.push(...child.textContent.trim().split(" "));
          break;
      }
    }
  }

  // text with stars left in pattern form
  raw(node, scope) {
    return [...node.childNodes]
      .map((child) => (child.nodeType === 3 ? child.data : child.tagName === "star" ? scope.stars[(child.getAttribute("index") || 1) - 1] || "" : this.raw(child, scope)))
      .join("")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();
  }
}

/* ---------------------------------------------------------------------- */
/* How Arx types                                                            */
/* ---------------------------------------------------------------------- */

// "waa~" → "waaaaa"
const stretch = (text) => text.replace(/([a-zA-Z])~/g, (_, letter) => letter.repeat(2 + ((Math.random() ** 1.6 * 5) | 0)));

const CASUAL = [
  [/\byou are\b/g, "ur"],
  [/\byour\b/g, "ur"],
  [/\byou\b/g, "u"],
  [/\bi am\b/g, "im"],
  [/\bdo not\b/g, "dont"],
  [/\b(what|that|it|how|who) is\b/g, "$1s"],
  [/\bwant to\b/g, "wanna"],
  [/\bgoing to\b/g, "gonna"],
  [/\bbecause\b/g, "cuz"],
];
const casual = (words) => {
  let text = words.toLowerCase().replace(/([\u3040-\u30ff\u3400-\u9fff]) (?=[\u3040-\u30ff\u3400-\u9fff])/g, "$1");
  for (const [from, to] of CASUAL) text = text.replace(from, to);
  return text;
};

// I ↔ you, ELIZA's whole trick
const SWAP = { I: "YOU", ME: "YOU", MY: "YOUR", MINE: "YOURS", MYSELF: "YOURSELF", AM: "ARE", YOU: "ME", YOUR: "MY", YOURS: "MINE", YOURSELF: "MYSELF" };
const swap = (words) => words.split(" ").map((word) => SWAP[word] || word).join(" ");
