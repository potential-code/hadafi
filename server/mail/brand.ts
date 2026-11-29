import { CONTACT_EMAIL } from "../../shared/contact";

/**
 * The brand every email is drawn in: the one place for Hadafi's name, domain,
 * footer, logo and colours. Templates read it as `brand` (`@root.brand` inside
 * partials) and never hard-code a colour or the programme's name.
 *
 * Potential email design (29 Nov 2026): one white card with a dark brand band
 * and the WHITE logo on top, a 3px accent strip, a dark code panel, hairline
 * info rows and a night footer band. It is built for Outlook dark mode, which
 * inverts light colours but leaves images and dark fills alone. Compact v2
 * spacing (29 Nov 2026): a code email fits one Outlook reading pane unscrolled.
 *
 * Colours come from client/app/globals.css (brand-primary #e41674, -dark
 * #b50d5c, -light #f0338a, ui-brand #c8106a, text #1A0A12). Buttons use the
 * site's own primary button (white on #c8106a, 5.6:1): white on the #f0338a
 * accent is only 3.8:1.
 */
export const BRAND = {
  name: "Hadafi",
  /** What the programme is, under the name in the footer. */
  tagline: "Women Entrepreneurship Program",
  /** First footer line. */
  programme: "Hadafi · a Potential.org programme",
  domain: "hadafi.potential.org",
  /** Copyright holder on the footer's last line. */
  copyright: "Potential.org",
  /** Shown in every footer; shared/contact.ts is the one source. */
  contactEmail: CONTACT_EMAIL,
  /**
   * White lockup for the dark band (client/public/images, a 2x+ PNG). width and
   * height are the DISPLAY size: about 29px tall (compact v2), the file's own
   * aspect ratio; the high-resolution file stays the same.
   */
  logo: {
    path: "/images/email-logo-white.png",
    width: 136,
    height: 29,
    alt: "Hadafi – Women Entrepreneurship Program, powered by potential.org",
  },
  colors: {
    /** Header band. */
    band: "#b50d5c",
    /** Footer band and code panel. */
    night: "#2b0718",
    /** Strip under the band, code label, footer link (all on dark). */
    accent: "#f0338a",
    /** Labels and links on the white body. */
    accentText: "#b50d5c",
    /** Headings and strong values. */
    ink: "#1a0a12",
    /** Paragraphs. */
    body: "#43293a",
    /** Small print. */
    small: "#735a68",
    /** Info-row rules. */
    hairline: "#f0dfe8",
    /** Secondary text on the footer band. */
    footerText: "#e8c9d8",
    button: "#c8106a",
    buttonText: "#ffffff",
  },
  font: "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif",
} as const;

export type Brand = typeof BRAND;
