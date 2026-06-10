import { fileURLToPath } from 'node:url';

import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Canvas, Image, SKRSContext2D } from '@napi-rs/canvas';
import { readFileSync } from 'fs';
import path from 'path';

import { loadImageCached } from '@/api/imageCache.js';
import logger from '@/logger.js';

const FONT_FAMILY = 'monospace';

export const BOA_LOGO_BUFFER = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'boa-logo.png'),
);

let _logoImage: Image | null = null;
async function getLogoImage(): Promise<Image> {
  if (!_logoImage) _logoImage = await loadImage(BOA_LOGO_BUFFER);
  return _logoImage;
}

export const TOKENS = {
  COLORS: {
    BG: '#1a1b1e',
    GOLD: '#C9A84C',
    WHITE: '#ffffff',
    HEADER_MUTED: '#80848e',
    KEY: '#5c5f66',
    SEP: '#26272b',
    TABLE_HEADER_BG: '#141517',
    FOOTER_BG: '#141517',
    FOOTER_TEXT: '#3f4147',
    VALUE_GOLD: '#C9A84C',
    VALUE_GREEN: '#27AE60',
    VALUE_AMBER: '#E6A817',
    VALUE_RED: '#C0392B',
    VALUE_MUTED: '#3f4147',
    HEAD_PLACEHOLDER: '#2b2335',
  },
  SPACING: {
    CARD_W: 560,
    PAD_X: 20,
    BORDER_H: 3,
    HEADER_H: 70,
    IDENTITY_H: 64,
    BODY_H: 120,
    PROFILE_H: 36,
    ROW_H: 24,
    TABLE_HEADER_H: 24,
    TABLE_ROW_H: 24,
    TABLE_SPACER_H: 8, // spacer after table
    FOOTER_H: 24,
    LEDGER_PAD: 8,
    TEXT_BASELINE_OFFSET: 2, // subpixel alignment for canvas text rendering
  },
} as const;

export class CardBuilder {
  private ctx: SKRSContext2D;
  private canvas: Canvas;
  private y = 0;
  private scale = 2;

  constructor(
    private width: number,
    private height: number,
  ) {
    this.canvas = createCanvas(width * this.scale, height * this.scale);
    this.ctx = this.canvas.getContext('2d');
    this.ctx.scale(this.scale, this.scale);
    this.init();
  }

  private init(): void {
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
    this.ctx.fillStyle = TOKENS.COLORS.BG;
    this.ctx.fillRect(0, 0, this.width, this.height);
    this.ctx.fillStyle = TOKENS.COLORS.GOLD;
    this.ctx.fillRect(0, 0, this.width, TOKENS.SPACING.BORDER_H);
    this.y = TOKENS.SPACING.BORDER_H;
  }

  public async drawHeader(title: string, subtitle: string): Promise<void> {
    const LOGO_SIZE = 40;
    const logo = await getLogoImage();
    const centerY = this.y + TOKENS.SPACING.HEADER_H / 2;

    const logoY = centerY - LOGO_SIZE / 2;
    this.ctx.drawImage(logo, TOKENS.SPACING.PAD_X, logoY, LOGO_SIZE, LOGO_SIZE);

    const textX = TOKENS.SPACING.PAD_X + LOGO_SIZE + 15;
    this.ctx.textBaseline = 'middle';

    this.ctx.font = `bold 14px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.GOLD;
    this.ctx.fillText(
      title.toUpperCase(),
      textX,
      centerY - 10 + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
    );

    this.ctx.font = `12px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.HEADER_MUTED;
    this.ctx.fillText(subtitle, textX, centerY + 10 + TOKENS.SPACING.TEXT_BASELINE_OFFSET);

    this.y += TOKENS.SPACING.HEADER_H;
  }

  public async drawIdentity(opts: {
    ign: string | null;
    username: string;
    headUrl: string;
  }): Promise<void> {
    const HEAD_SIZE = 44;
    const HEAD_X = this.width - TOKENS.SPACING.PAD_X - HEAD_SIZE;
    const HEAD_Y = this.y + 10;

    this.ctx.textBaseline = 'middle';

    this.ctx.font = `bold 14px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.WHITE;
    this.ctx.fillText(
      opts.ign ?? 'Not Linked',
      TOKENS.SPACING.PAD_X,
      this.y + TOKENS.SPACING.IDENTITY_H / 2 - 9 + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
    );

    this.ctx.font = `12px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.HEADER_MUTED;
    this.ctx.fillText(
      `@${opts.username}`,
      TOKENS.SPACING.PAD_X,
      this.y + TOKENS.SPACING.IDENTITY_H / 2 + 9 + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
    );

    await this.drawHead(this.ctx, opts.headUrl, HEAD_X, HEAD_Y, HEAD_SIZE);
    this.y += TOKENS.SPACING.IDENTITY_H;
    this.drawSeparator();
  }

  public async drawBody(url: string, height: number): Promise<void> {
    const centerX = this.width / 2;
    try {
      const img = await loadImageCached(url);
      // Guard a degenerate CDN response; a 0-height image would make width NaN.
      const aspect = img.height > 0 ? img.width / img.height : 0.5;
      const width = height * aspect;
      this.ctx.drawImage(img, centerX - width / 2, this.y, width, height);
    } catch (err) {
      logger.warn({ url, err }, 'Failed to load Minecraft body image');
      // Body renders are ~1:2; approximate that ratio for the placeholder.
      const width = height / 2;
      this.ctx.fillStyle = TOKENS.COLORS.HEAD_PLACEHOLDER;
      this.ctx.fillRect(centerX - width / 2, this.y, width, height);
    }
    this.y += height;
  }

  public async drawProfileRow(opts: {
    name: string;
    rightText: string;
    headUrl: string;
  }): Promise<void> {
    const HEAD_SIZE = 36;
    const rowHeight = TOKENS.SPACING.PROFILE_H + 6;
    // Center the head image vertically in the row
    const headY = this.y + (rowHeight - HEAD_SIZE) / 2;
    await this.drawHead(this.ctx, opts.headUrl, TOKENS.SPACING.PAD_X, headY, HEAD_SIZE);

    const nameX = TOKENS.SPACING.PAD_X + HEAD_SIZE + 10;
    this.ctx.textBaseline = 'middle';
    const midY = this.y + rowHeight / 2;

    this.ctx.font = `bold 13px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.WHITE;
    this.ctx.fillText(opts.name, nameX, midY + TOKENS.SPACING.TEXT_BASELINE_OFFSET);

    this.ctx.font = `11px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.HEADER_MUTED;
    const rightW = this.ctx.measureText(opts.rightText).width;
    this.ctx.fillText(
      opts.rightText,
      this.width - TOKENS.SPACING.PAD_X - rightW,
      midY + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
    );

    this.y += rowHeight;
  }

  public drawLedger(rows: Array<{ key: string; value: string; color?: string }>): void {
    for (const row of rows) {
      const midY = this.y + TOKENS.SPACING.ROW_H / 2;
      this.ctx.textBaseline = 'middle';

      this.ctx.font = `11px ${FONT_FAMILY}`;
      this.ctx.fillStyle = TOKENS.COLORS.KEY;
      this.ctx.fillText(
        row.key.toUpperCase(),
        TOKENS.SPACING.PAD_X,
        midY + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
      );

      this.ctx.font = `12.5px ${FONT_FAMILY}`;
      this.ctx.fillStyle = row.color ?? TOKENS.COLORS.WHITE;

      let val = row.value;
      const maxW = this.width - TOKENS.SPACING.PAD_X * 2 - 100;
      while (val.length > 3 && this.ctx.measureText(val).width > maxW) val = val.slice(0, -1);
      if (val !== row.value) val = val.slice(0, -1) + '...';

      const valW = this.ctx.measureText(val).width;
      this.ctx.fillText(
        val,
        this.width - TOKENS.SPACING.PAD_X - valW,
        midY + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
      );

      this.drawSeparator(this.y + TOKENS.SPACING.ROW_H);
      this.y += TOKENS.SPACING.ROW_H;
    }
  }

  public drawTable(opts: {
    columns: Array<{ header: string; x: number; align?: 'left' | 'right' }>;
    rows: Array<Array<{ text: string; color?: string; bold?: boolean }>>;
    emptyText?: string;
  }): void {
    const headerHeight = TOKENS.SPACING.ROW_H;
    this.ctx.textBaseline = 'middle';

    this.ctx.fillStyle = TOKENS.COLORS.TABLE_HEADER_BG;
    this.ctx.fillRect(0, this.y, this.width, headerHeight);

    this.ctx.font = `10px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.KEY;
    const midY = this.y + headerHeight / 2;

    for (const col of opts.columns) {
      const x =
        col.align === 'right'
          ? this.width - TOKENS.SPACING.PAD_X - this.ctx.measureText(col.header).width
          : col.x + TOKENS.SPACING.PAD_X;
      this.ctx.fillText(col.header, x, midY + TOKENS.SPACING.TEXT_BASELINE_OFFSET);
    }

    this.y += headerHeight;
    this.drawSeparator();

    if (opts.rows.length === 0) {
      this.ctx.font = `12px ${FONT_FAMILY}`;
      this.ctx.fillStyle = TOKENS.COLORS.HEADER_MUTED;
      this.ctx.textBaseline = 'middle';
      const midRowY = this.y + TOKENS.SPACING.TABLE_ROW_H / 2;
      this.ctx.fillText(
        opts.emptyText ?? '(no items)',
        TOKENS.SPACING.PAD_X,
        midRowY + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
      );
      this.y += TOKENS.SPACING.TABLE_ROW_H;
    } else {
      for (const row of opts.rows) {
        const midRowY = this.y + TOKENS.SPACING.TABLE_ROW_H / 2;
        this.ctx.textBaseline = 'middle';

        row.forEach((cell, i) => {
          const col = opts.columns[i];
          this.ctx.font = `${cell.bold ? 'bold ' : ''}12px ${FONT_FAMILY}`;
          this.ctx.fillStyle = cell.color ?? TOKENS.COLORS.WHITE;

          let text = cell.text;
          let nextX = opts.columns[i + 1]?.x ?? this.width - TOKENS.SPACING.PAD_X;
          if (nextX <= col.x) nextX = this.width - TOKENS.SPACING.PAD_X;

          const maxW = nextX - col.x - (col.align === 'right' ? 0 : 5);

          if (col.align !== 'right') {
            while (text.length > 3 && this.ctx.measureText(text).width > maxW)
              text = text.slice(0, -1);
            if (text !== cell.text) text = text.slice(0, -1) + '...';
          }

          const x =
            col.align === 'right'
              ? this.width - TOKENS.SPACING.PAD_X - this.ctx.measureText(text).width
              : col.x + TOKENS.SPACING.PAD_X;
          this.ctx.fillText(text, x, midRowY + TOKENS.SPACING.TEXT_BASELINE_OFFSET);
        });
        this.y += TOKENS.SPACING.TABLE_ROW_H;
      }
    }
    this.y += TOKENS.SPACING.TABLE_SPACER_H;
  }

  public drawFooter(leftText = 'AZALEA CREDIT SYSTEM', rightText = isoDate()): void {
    const footerY = this.height - TOKENS.SPACING.FOOTER_H;
    this.ctx.fillStyle = TOKENS.COLORS.FOOTER_BG;
    this.ctx.fillRect(0, footerY, this.width, TOKENS.SPACING.FOOTER_H);
    this.ctx.font = `10px ${FONT_FAMILY}`;
    this.ctx.fillStyle = TOKENS.COLORS.FOOTER_TEXT;
    this.ctx.textBaseline = 'middle';
    const midY = footerY + TOKENS.SPACING.FOOTER_H / 2;

    this.ctx.fillText(
      leftText.toUpperCase(),
      TOKENS.SPACING.PAD_X,
      midY + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
    );
    const dateW = this.ctx.measureText(rightText).width;
    this.ctx.fillText(
      rightText,
      this.width - TOKENS.SPACING.PAD_X - dateW,
      midY + TOKENS.SPACING.TEXT_BASELINE_OFFSET,
    );
  }

  public skip(px: number): void {
    this.y += px;
  }

  private drawSeparator(yOverride?: number): void {
    this.ctx.fillStyle = TOKENS.COLORS.SEP;
    this.ctx.fillRect(0, yOverride ?? this.y, this.width, 1);
  }

  private async drawHead(
    ctx: SKRSContext2D,
    url: string,
    x: number,
    y: number,
    s: number,
  ): Promise<void> {
    try {
      const img = await loadImageCached(url);
      const r = 6;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + s - r, y);
      ctx.quadraticCurveTo(x + s, y, x + s, y + r);
      ctx.lineTo(x + s, y + s - r);
      ctx.quadraticCurveTo(x + s, y + s, x + s - r, y + s);
      ctx.lineTo(x + r, y + s);
      ctx.quadraticCurveTo(x, y + s, x, y + s - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, x, y, s, s);
      ctx.restore();
    } catch (err) {
      logger.warn({ url, err }, 'Failed to load Minecraft head image');
      ctx.fillStyle = TOKENS.COLORS.HEAD_PLACEHOLDER;
      ctx.fillRect(x, y, s, s);
    }
  }

  public toBuffer(): Promise<Buffer> {
    // encode() is async and runs PNG compression off the main thread (libuv pool).
    return this.canvas.encode('webp', 90);
  }
}

export function isoDate(): string {
  const iso = new Date().toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}
