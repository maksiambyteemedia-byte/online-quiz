import { describe, expect, it } from "vitest";
import { isUndeliverableAddress } from "./deliverability";
import {
  escapeHtml,
  inviteEmail,
  notificationEmail,
  passwordResetEmail,
  verificationEmail,
} from "./templates";

describe("isUndeliverableAddress", () => {
  it.each([
    ["student@examflow.test", true],
    ["a@example.com", true],
    ["a@mail.example.org", true],
    ["a@foo.invalid", true],
    ["a@localhost", true],
    ["no-at-sign", true],
    ["someone@university.edu", false],
    ["someone@gmail.com", false],
    ["a@testing.com", false],
  ])("%s → %s", (email, expected) => {
    expect(isUndeliverableAddress(email)).toBe(expected);
  });
});

describe("email templates", () => {
  it("escapes HTML special characters", () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;",
    );
  });

  it("never injects a user-controlled name as raw HTML", () => {
    const email = verificationEmail({
      name: "<img src=x onerror=alert(1)>",
      url: "https://app.test/verify-email?token=abc",
    });
    expect(email.html).not.toContain("<img src=x");
    expect(email.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("includes the action link in both HTML and plain text", () => {
    const url = "https://app.test/reset-password?token=abc";
    const email = passwordResetEmail({ name: "Ana", url });
    expect(email.text).toContain(url);
    expect(email.html).toContain(url);
    expect(email.subject).toMatch(/reset/i);
  });

  it("sends account emails as a plain letter: no picture, the link once, same words twice", () => {
    const url = "https://app.test/verify-email?token=abc&x=1";
    for (const email of [
      verificationEmail({ name: "Ana", url }),
      passwordResetEmail({ name: "Ana", url }),
      inviteEmail({ name: "Ana", role: "Teacher", invitedBy: "Admin", url, days: 7 }),
    ]) {
      expect(email.subject).toContain("KYAU ExamFlow");
      expect(email.html).not.toContain("<img");
      expect(email.html.match(/href=/g)).toHaveLength(1);
      expect(email.html).toContain(
        '<a href="https://app.test/verify-email?token=abc&amp;x=1">https',
      );
      for (const line of email.text.split("\n\n")) expect(email.html).toContain(escapeHtml(line));
    }
  });

  it("only links web addresses", () => {
    const email = verificationEmail({ name: "https://evil.test", url: "javascript:alert(1)" });
    expect(email.html).not.toContain("href=");
  });

  it("shows the logo in notifications, from the site they link to", () => {
    const note = (url: string) =>
      notificationEmail({ name: "Ana", title: "T", body: "B", url, cta: "Open" }).html;
    expect(note("https://exam.example.org/x")).toContain(
      '<img src="https://exam.example.org/logo.png" alt=""',
    );
    expect(note("/x")).not.toContain("<img");
    expect(note("/x")).toContain(">KYAU ExamFlow</span>");
  });
});

describe("notification and invite emails", () => {
  it("escapes the title and every body line and keeps the link", () => {
    const email = notificationEmail({
      name: "Ana",
      title: "New exam: <b>SQL</b>",
      body: "Opens <soon>\n\nCloses later",
      url: "https://app.test/student/exams/1",
      cta: "Open exam",
    });
    expect(email.subject).toBe("New exam: <b>SQL</b>");
    expect(email.html).toContain("New exam: &lt;b&gt;SQL&lt;/b&gt;");
    expect(email.html).toContain('<p style="margin:0 0 8px">Opens &lt;soon&gt;</p>');
    expect(email.html).toContain("Closes later");
    expect(email.text).toContain("Open exam: https://app.test/student/exams/1");
  });

  it("invites with the role, the inviter and the expiry", () => {
    const email = inviteEmail({
      name: "Tom",
      role: "Teacher",
      invitedBy: "Admin <x>",
      url: "https://app.test/reset-password?token=t&invite=1",
      days: 7,
    });
    expect(email.html).toContain("Admin &lt;x&gt;");
    expect(email.text).toContain("teacher account");
    expect(email.text).toContain("7 days");
    expect(email.text).toContain("https://app.test/reset-password?token=t&invite=1");
  });
});
