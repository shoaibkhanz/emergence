// A folder's files, one shown at a time: for a skill's page in the Library and for its window.
import { div, image } from "gpui-kit";
import { v_flex, h_flex, TextView, Editor, ScrollHandle } from "gpui-base";
import { exec, home, appHome, readTextFile } from "herdr";
import { codeView } from "./code-view.js";
import { fileList } from "./file-list.js";
import { readImage, dropPictures, pictureSize, imageFacts, BACKDROP } from "./file-image.js";
import { parseFrontMatter } from "./skill-text.js";
import { fileKind, resolveLink, formatSize } from "./lib.js";
import { tilde } from "./tilde.js";

const MAX = 1048576; // readTextFile's limit
const PICTURES = "data/skills/pictures"; // where its pictures are copied for Herdr to draw (file-image.js)
export const quiet = (t, text) => div().p(16).text_center().text_size(13).text_color(t.muted).child(text);

export class FileView {
  // files: [{ path, size }], null until listed. view: the file shown, when its text is already read.
  constructor(dir, files = null, view = null, scroll = ScrollHandle.new()) {
    Object.assign(this, { dir, files, view, code: null, copies: [], closed: false, scroll });
  }

  show(path, cx) {
    cx.spawn(async (cx) => { await this.read(path); cx.notify(); });
  }

  // Makes `path` the shown file and loads it; a newer pick wins over a slower read.
  async read(path) {
    const f = this.files?.find((x) => x.path === path), kind = fileKind(path);
    this.code?.release();
    this.code = null;
    const view = (this.view = { path, text: null, note: null });
    await this.dropCopies();
    if (!f) return void (view.note = "This file is gone.");
    if (kind === "image") {
      const pic = await readImage(`${this.dir}/${path}`, exec, appHome(), PICTURES);
      if (pic?.image?.copy) this.copies.push(pic.image.copy);
      if (this.closed) return this.dropCopies();
      if (this.view !== view) return; // another file picked meanwhile: its copy goes with the next pick or the close
      if (pic.error) return void (view.note = pic.image ? `${imageFacts(pic.image)} · ${pic.error}` : pic.error);
      return void (view.image = pic.image);
    }
    if (kind === "asset") return void (view.note = `${formatSize(f.size)} · binary asset, not previewed.`);
    if (f.size > MAX) return void (view.note = `${formatSize(f.size)} · larger than 1 MB, not shown.`);
    let text = null;
    try { text = await readTextFile(`${this.dir}/${path}`); } catch {}
    if (this.view !== view || this.closed) return;
    if (text === null) view.note = "This file couldn't be read.";
    else if (text.includes("\0")) view.note = `${formatSize(f.size)} · binary file, not previewed.`;
    else if (kind === "md") { const fm = parseFrontMatter(text); view.text = fm.body; view.meta = fm.meta; }
    else this.code = codeView(text, path);
  }

  // Deletes the pictures this view copied: only its own (another may be showing its).
  async dropCopies() {
    const gone = this.copies;
    this.copies = [];
    await dropPictures(exec, gone);
  }

  async close() {
    this.closed = true;
    this.code?.release();
    this.code = null;
    await this.dropCopies();
  }

  /** The list of files; place and w are file-list.js's. */
  list(t, place, w) {
    return fileList(t, { files: this.files, on: this.files.findIndex((f) => f.path === this.view?.path), scroll: this.scroll, place, w,
      pick: (fi, cx) => this.show(this.files[fi].path, cx),
      look: (f) => ({ tail: ["asset", "image"].includes(fileKind(f.path)) ? [div().flex_none().text_size(11).text_color(t.dim).child(formatSize(f.size))] : [] }) });
  }

  /** The file shown, in w by h px. about: SKILL.md starts with its description and folder. */
  draw(t, { w, h, about = false }) {
    const v = this.view, cur = v.path, files = this.files ?? [];
    if (v.note) return v_flex().flex_1().items_center().justify_center().px(16).child(div().text_size(13).text_color(t.muted).child(v.note));
    if (v.image) {
      const fit = pictureSize(v.image, Math.max(120, w - 48), Math.max(120, h - 48));
      return v_flex().id(`sk-pic-${cur}`).flex_1().min_h(0).items_center().justify_center().p(24)
        .child(div().w(fit.width).h(fit.height).flex_none().rounded(4).overflow_hidden().bg(BACKDROP).child(image(v.image.src).w(fit.width).h(fit.height)));
    }
    if (this.code) return Editor.new(this.code).flex_1().min_h(0);
    if (v.text === null) return quiet(t, "Loading…");
    const desc = v.meta?.description;
    return v_flex().id(`md-scroll-${this.dir}/${cur}`).flex_1().min_w(0).min_h(0).overflow_y_scrollbar()
      .child(v_flex().w_full().max_w(720).px(24).py(20).gap(16)
        .when(about && cur === "SKILL.md", (el) => el.child(v_flex().gap(6)
          .when(Boolean(desc), (d) => d.child(div().text_size(13).line_height("20px").text_color(t.muted).child(desc)))
          .child(h_flex().gap(8).items_center().text_size(11).text_color(t.dim)
            .child(div().min_w(0).text_ellipsis_start().whitespace_nowrap().overflow_hidden().font_family("Geist Mono").child(tilde(this.dir, home())))
            .child(div().flex_none().child(`${files.length} file${files.length === 1 ? "" : "s"}`)))))
        // A link to one of these files shows it; anything else opens outside.
        .child(div().text_size(13).text_color(t.foreground).child(TextView.markdown(`md-${this.dir}/${cur}`, v.text).selectable(true)
          .on_link_click((url, cx) => { const f = resolveLink(url, files.map((x) => x.path), cur); if (f) this.show(f, cx); else cx.open_url(url); }))));
  }
}
