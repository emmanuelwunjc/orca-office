# orca-office

One small view of what all your AI agents do in [Orca](https://github.com/stablyai/orca).

This is an unofficial tool for Orca. The makers of Orca do not maintain it or endorse it.

Orca is an app that runs several AI coding agents at the same time. With many agents, it is easy to lose track of them. This tool puts them in one list, so you see who waits for you.

![A drawing of an office with a Shiba Inu at each desk. Each desk is one agent. The data is invented.](docs/web-1440.png)

The web page in a browser, with invented data.

## What it shows

- **Waits for you:** questions and agents that need your answer.
- **Projects:** how far each project is, from small files that you or your agents write.
- **Departments:** the agents in groups (for example Build or Review), with what each one does. Each agent is Working, Quiet, Waits for you, or Not known.

## What works now, and what comes next

| Part | State |
|---|---|
| A panel in the right sidebar of Orca | Works |
| The web page with the Shiba office, on a local web server | Works |
| Start of the server at login | Next version |

## Start

You need macOS, Orca 1.4.320 or later with plugins on, and Node.js. It was developed with Orca 1.4.321 and Node 26. Other systems are not tested.

1. Get the files and make your config file:

   ```sh
   git clone https://github.com/emmanuelwunjc/orca-office.git
   cd orca-office
   mkdir -p ~/.orca/office-panel
   cp -n config.example.json ~/.orca/office-panel/config.json
   ```

2. Change the names in `~/.orca/office-panel/config.json` to your bots, projects and [departments](#departments).
3. Install the plugin. In this folder, run:

   ```sh
   orca plugin install "$PWD"
   ```

4. Orca does not install it yet. It shows the access that the plugin gets, and a command with `--approve`. Read the access, then run that command.

**The plugin has the full access of your user account.** Orca has no limited permission for a plugin of this type. "It only reads" is a promise of this code.

### Departments

To put a worker in a department, write the word in brackets in front of its task:

```text
[QA] Test the export
```

The page shows the agent in QA, with the title "Test the export". Write 4 to 7 words, at most 60 characters. The page does not check this.

- `[` is the first character. There is no space directly inside the brackets. A space and a title follow `]`.
- The word is one name in `departments` in your config, in any letter case. Another word stays in the title and has no effect.
- A bot home chat does not read the word. It goes to `bots[name]`, else to Leads. `[Leads]` from a worker has no effect and stays in the title.
- A worker with no word goes to `bots[name]` of the bot that started it, then to a `titleWords` match, then to Not sure.

An old config file does not get new names by itself. To get all the departments, add them to your `~/.orca/office-panel/config.json`:

```json
"departments": ["Leads", "Build", "Review", "QA", "Security", "Release", "Cloud", "Communication", "Intake"]
```

### The web page (optional)

```sh
node src/web/main.js                     # start. Ctrl+C stops it
OFFICE_PORT=4800 node src/web/main.js    # a different port
```

The page is an office seen from above. On top, a band shows who waits for you: it is red only when something waits. Each department is a room, and each agent is a dog at a desk. A configured department other than Leads with no agent is a small "Closed" room. It says "Not known" when the read is not complete or the page is old. Hover over a desk, or focus it, to see a card with the details and a line to the desk. A click, Enter or Space keeps the card. Escape or "Close" closes it. In a narrow window, or when no free place exists, the card is a sheet at the bottom. The sheet goes to the top when it would hide its desk. In a narrow window the card opens only with a click, Enter or Space. It asks for new data every 16 seconds, only while you can see it. A line at the top says when the data is old. A button in the top header switches the web page copy between English and Simplified Chinese and saves the choice in the browser (`localStorage`), while live names and titles from agents stay as written.

#### Leads, corners and card facts

A lead is a bot home chat of a bot with no department in `bots`, or with `Leads`. Its desk shows how many workers of its bot are not done.

- **Quiet corner** (in the Leads room): a lead bot with nothing to do, as a small drawing and its name. Its home chat is done or it has none, each of its workers is done, and its item list is read, complete, current and has no open "needs you" item, also no snoozed one. A bot with no home chat says "Not known" there. In each other case the home chat keeps its desk, and a finished chat says "Chat done". A bot gets one such desk, for its newest finished home chat. The title of a "Chat done" desk is the title of an item in progress of its bot. With no such item it says "No open work", or "Item list not current" when the item list is not read or is old. It does not use the task title or the last request, because each can hold a chat message.
- A bot with no home chat, no worker and a "needs you" item has no desk and no mark. It shows only in the band at the top, and a snoozed item does not show there. With only items in progress, such a bot is in the quiet corner.
- **Coffee corner** (next to the Leads room): the workers that finished in the last hour, with up to 3 titles. The number can be low, because a closed terminal can leave the read.
- When the agent read of this computer or the bot list is not complete, there is no lead count and no corner. A finished home chat then gets a desk.
- **A second computer** (a computer that you paired with Orca): when it answers, the page reads it too and shows desks from both computers. Each quiet bot says its computer ("On this computer", or "On office-pc" for a bot of that computer). When a paired computer is not read yet, is off, has old data, or has a cut list, the corners and the counts stay for this computer only. Each bot in the quiet corner says "On this computer", because it can have a worker on the other computer. The agent count at the top, the lead count and the coffee count also say "on this computer" and count only this computer's rows. A bot of this computer is a bot whose `server` is missing or null in the reply of `orca bot list`. Each other bot is a bot of a different computer and is not in the quiet corner while any computer is not read. The count per state stays hidden, the waiting title keeps "or more", and an empty room says "Not known".
- **The card** also shows why the agent is in its department, who gave the job, the last step (a tool name), the time of the last report and the last words. A lead card says "Needs you or in progress: N". Waiting and planned items are not read, so they are not in that number.

**"Last words" can show private text.** It is the first line of the last message of the agent, at most 160 characters. The card removes the Markdown marks from it: a `#` heading mark at the start, paired `**` and `__` around words, and backticks. A name such as `a_b` or `__init__.py` stays as it is. A message can hold raw tool output, and thus passwords, keys or other secrets. Last words, task titles, item titles and tool names of a paired second computer also show on the page and in the sidebar panel. The page listens only on this computer, needs the key and escapes the text. It does not remove secrets. Do not share your screen or a picture of a card before you read it.

The data needs a key, because other accounts on your computer can reach a local port. The first start makes the key. This command copies your bookmark, with the key, to the clipboard. If you set `OFFICE_PORT`, put that port in the command.

```sh
printf 'http://127.0.0.1:4747/#%s' "$(cat ~/.orca/office-panel/web-key)" | pbcopy
```

On Windows, the file mode 0600 sets no access rights. The default home folder permissions protect the key: the owner account, Administrators and SYSTEM. The app does not narrow those permissions.

The browser keeps the key in its history and bookmarks, and browser sync can copy it to your other computers. When the server does not run, another account can listen on the port, and your bookmark then gives it the key. An open tab of the page does the same, so close it before you stop the server. For a new key, stop the server, run `rm ~/.orca/office-panel/web-key`, start the server, and make a new bookmark.

## What it reads

- Three read-only Orca commands: `orca worktree ps`, `orca bot list` and `orca bot item list`. The tool sends these three read-only Orca commands to paired computers too: `orca bot list` asks all paired computers, `orca worktree ps --environment <name>` reads the agents of a paired computer, and `orca bot item list --bot <bot> --status needs-you,in-progress --limit 100 --json --environment <target>` (with optional `--cursor <cursor>` before `--environment`) reads the open items of a paired bot. These give agent states, task titles, the last tool name and last message of an agent, the last request to a bot, and open items. Last words, task titles, item titles and tool names of the second computer show on the page and in the sidebar panel.
- `~/.orca/office-panel/config.json`: your names. The key `ticketPrefixes` (for example `["K"]`) names your ticket codes. A title `K62: fix the date` then shows "Fix the date" on the desk, and `K62` on the small line.
- `~/.orca/office-panel/progress/<project>.json`: one file for each project in your config.

It writes two things: the key file `~/.orca/office-panel/web-key`, and (in Orca) the names of the blocks that you have open.

**The code of this tool sends no data off your computer.** It has no internet address. Its only network connection is between your browser and the local server. The web server listens only on `127.0.0.1`, which is your own computer. The command list is in `src/collect.js`, and a test in `tests/collect.test.js` checks the network code. Orca itself is a different program: the `orca` commands can ask computers that you paired with Orca.

### Progress files

```json
{"project":"Lighthouse","goal":"First release","done":9,"total":20,"unit":"tasks","updatedAt":"2026-01-15T14:05:00Z"}
{"project":"Year Book","state":"Almost complete","updatedAt":"2026-01-15T13:40:00Z"}
```

Each line is one full file. The file name is the name in the `progress` list of your config, for example `Year Book.json`.

## Tests

```sh
node --test
orca plugin test .
orca plugin validate .
orca plugin inspect .
node tests/make-preview.js preview.html    # one page of the panel, with invented data
node tests/serve-demo.js 28                # the web page with invented agents (5, 14, 28 or any number): http://127.0.0.1:4748/#demo
```

## Remove

```sh
orca plugin uninstall local.office-panel   # a folder install has the publisher "local"
rm -r ~/.orca/office-panel                 # also deletes your config, key and progress files
```

Then delete the `orca-office` folder.

## Files

| File | Job |
|---|---|
| `src/collect.js` | Runs the Orca commands, reads the local files, keeps the last good reply |
| `src/model.js`, `src/sources.js`, `src/card-text.js` | Raw data, config and time give the panel model; `sources.js` normalizes paired computers and bot identity; `card-text.js` cuts a text of an agent to one line |
| `src/render.js` | The model gives escaped HTML and the CSS |
| `plugin/`, `orca-plugin.json` | The sidebar panel |
| `src/web/server.js`, `key.js`, `main.js` | The web server and its key |
| `src/web/page.js`, `client.js`, `style.css` | The web page |
| `src/web/poller.mjs` | The requests for new data and the line about old data |
| `src/web/i18n-dict.mjs`, `i18n.mjs` | English and Simplified Chinese dictionaries and localization helpers for the web page |
| `src/web/tie.mjs` | The place of the detail card and the path of its line |
| `src/web/rooms.mjs` | The room job texts, the furniture, the plant and the window |
| `src/web/scene.mjs`, `dog.mjs` | The desk drawing and the Shiba |

## License

[MIT](LICENSE). The code and the drawings were made for this project. It has no third-party packages.
