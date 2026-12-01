---
version: 1
slug: "app-landing-page-tsx"
primary_target: "app/(landing)/page.tsx"
related_targets: []
---

Scope: the home page (`/`). Visitor mode: Persuade. Audience: programmers deciding whether Peeper is worth trying first, contributors second. Action: try it (install command, playground). Proof: real compiler output for one program, a real diagnostic, real samples. Must keep: the compiler walkthrough and the cursor-eating frogs. Docs and playground keep their current look for now.

## Direction contract

THESIS: The home page is one chip die under the microscope. The compiler's stages are blocks on its floorplan, and reading down the page goes down through the layers, from your source to machine code. It refuses the split hero with a code window beside a headline, the traffic-light window frames, glow blobs and a row of equal feature cards.

OWN-WORLD: Darkfield (dark) or brightfield (light) micrograph. Violet-black substrate. The accent metal keeps the mascot’s teal (#4db6ac) and leaf green (#8bc34a) (owner, 2026-11-03), with copper and a thin violet film beside them. Blocks with seal-ring corners, standard-cell and routing textures drawn in CSS, etched labels in condensed caps at block edges, bond pads along the top and bottom. Big Shoulders for headlines and markings, Schibsted Grotesk for text, JetBrains Mono for code only.

STORY: Peeper is a small systems language whose compiler checks before it runs. The visitor sees each stage as a block holding a real line of its output, scrolls down through the layers in the walkthrough, sees a real error, then copies the install command or opens the playground. Features not built yet stay as empty outlined blocks.

FIRST VIEWPORT: A pad-ring header with the frog, links, search and theme. Below it the die fills the screen: the headline block (seven of twelve columns, five rows) holds the headline at die scale, one sentence, the copyable install command and "Try it in the playground". The other blocks are THIR, MIR, LLVM IR, x86-64, a dashed "not built yet" block, Run, and a corner block where the live frog sits.

FORM: Die Shot, number 7 of the ordered list. seed:b23b10f6dcae9912

SIGNATURE: Each stage block jumps to its layer in the walkthrough, which descends one vertical axis of layers while the program's rows turn into the next stage's.
