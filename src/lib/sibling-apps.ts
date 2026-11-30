/**
 * The company's other apps, reached from the home screen.
 *
 * Linked, and opened in a tab of their own — never pulled into an iframe.
 * That is the same decision already made for the static-calculations app and
 * for the same reasons: iOS files a framed site's storage under a different
 * origin, so anything it saves is lost to it, and it restricts the microphone
 * and the sharing that dictation and sending a PDF need. A link also means
 * their updates arrive on their own, with nothing to re-release here.
 */

/**
 * The schedule, kept by the operations manager.
 *
 * Not to be confused with העלאת לו״ז under שעות נוספות, which takes the
 * daily xlsx so that an hourly job can be matched against it. This is the
 * app that schedule is kept in; that is a file this app reads.
 */
export const SCHEDULE_APP_URL = "https://shemer-luz.pages.dev";
