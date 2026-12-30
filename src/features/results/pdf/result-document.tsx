import "server-only";
import {
  Document,
  Font,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { APP_NAME, UNIVERSITY_MOTTO, UNIVERSITY_NAME } from "@/lib/config";
import type { GradeOutcome } from "@/lib/domain/grading";
import {
  breakdownText,
  OUTCOME_LABEL,
  provisionalScoreText,
  resultOutcome,
  type OutcomeCounts,
} from "@/lib/results/outcome";
import { pdfRuns, truncate } from "@/lib/results/pdf-text";
import { BANGLA_FONT } from "./bangla-font";
import { SEAL_PNG } from "./seal";

/** Everything the result slip shows. Built by the route from an allow-listed view. */
export type ResultSlip = {
  examTitle: string;
  subject: string;
  studentName: string;
  studentEmail: string;
  attemptNo: number;
  startedAt: string;
  submittedAt: string;
  /** How the attempt ended, when not by the student, e.g. " (time ran out)". */
  endNote: string;
  score: string;
  maxScore: string;
  percentage: string;
  passMarks: string;
  passed: boolean;
  leftExam?: boolean;
  provisional: boolean;
  counts: OutcomeCounts;
  /** null when the exam does not allow reviewing answers. */
  items: Array<{
    number: number;
    stem: string;
    response: string;
    /** Photos of handwritten pages. The slip only says how many there are. */
    photoCount: number;
    awarded: string | null;
    marks: string;
    outcome: GradeOutcome;
    feedback: string | null;
  }> | null;
  generatedAt: string;
};

const OUTCOME: Record<GradeOutcome, string> = {
  CORRECT: "Correct",
  PARTIAL: "Partly correct",
  INCORRECT: "Incorrect",
  UNANSWERED: "Not answered",
  PENDING: "Awaiting grading",
};

/** Text sizes that may hold Bangla. */
const SIZES = { title: 16, normal: 10, small: 9 } as const;
type Size = keyof typeof SIZES;

for (const size of Object.keys(SIZES))
  Font.register({ family: `Bangla-${size}`, src: BANGLA_FONT });

/**
 * Joined Bangla letters (ক্ল, স্ত্র) are drawn as parts that the font moves into place. The renderer
 * (@react-pdf/render 4.7, still so in 4.7.2) shrinks those moves by fontSize / 1000 once too
 * often, so the parts land on the next letter. Each size gets its own copy of the font, which
 * makes up for it. The test "puts the parts of joined letters in place" fails if an update of the
 * renderer makes this unnecessary.
 */
let banglaReady: Promise<unknown> | undefined;
function prepareBangla(): Promise<unknown> {
  banglaReady ??= Promise.all(
    (Object.keys(SIZES) as Size[]).map(async (size) => {
      const descriptor = { fontFamily: `Bangla-${size}` };
      await Font.load(descriptor);
      const font = Font.getFont(descriptor)?.data as
        | { layout: (...args: unknown[]) => { positions: { xOffset: number; yOffset: number }[] } }
        | undefined;
      if (!font) throw new Error("The Bangla font did not load.");
      const layout = font.layout.bind(font);
      const factor = 1000 / SIZES[size];
      font.layout = (...args) => {
        const run = layout(...args);
        for (const position of run.positions) {
          position.xOffset *= factor;
          position.yOffset *= factor;
        }
        return run;
      };
    }),
  ).catch((error: unknown) => {
    banglaReady = undefined;
    throw error;
  });
  return banglaReady;
}

const INK = "#1d1d1f";
const MUTED = "#5f5f66";
const LINE = "#d9d9de";
const GREEN = "#02481e";
const GOLD = "#e0a02a";

const styles = StyleSheet.create({
  page: {
    padding: 40,
    paddingBottom: 56,
    fontSize: SIZES.normal,
    color: INK,
    fontFamily: "Helvetica",
  },
  frame: {
    position: "absolute",
    top: 14,
    left: 14,
    right: 14,
    bottom: 14,
    borderWidth: 2,
    borderColor: GOLD,
  },
  innerFrame: {
    position: "absolute",
    top: 18,
    left: 18,
    right: 18,
    bottom: 18,
    borderWidth: 1,
    borderColor: GREEN,
  },
  head1: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: GOLD,
    paddingBottom: 10,
  },
  seal: { width: 68, height: 68, marginRight: 14 },
  university: { fontSize: 20, color: GREEN, fontFamily: "Times-Bold" },
  motto: { fontSize: 11, color: GREEN, fontFamily: "Times-Italic", marginTop: 3 },
  heading: {
    fontSize: 20,
    color: GREEN,
    fontFamily: "Times-Bold",
    textAlign: "center",
    marginTop: 14,
  },
  powered: { fontSize: 9, color: GREEN, textAlign: "center", marginTop: 3 },
  title: { fontSize: SIZES.title, fontFamily: "Helvetica-Bold", marginTop: 14 },
  subtitle: { color: MUTED, marginTop: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 16 },
  cell: { width: "50%", marginBottom: 8 },
  label: { color: MUTED, fontSize: 8, textTransform: "uppercase", letterSpacing: 0.5 },
  value: { marginTop: 2 },
  scoreBox: {
    marginTop: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 6,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  score: { fontSize: 22, fontFamily: "Helvetica-Bold" },
  outcome: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  note: { color: MUTED, marginTop: 6, fontSize: 9 },
  sectionTitle: { fontSize: 12, fontFamily: "Helvetica-Bold", marginTop: 20, marginBottom: 6 },
  row: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    paddingVertical: 6,
  },
  head: { fontFamily: "Helvetica-Bold", color: MUTED, fontSize: 8 },
  colNo: { width: 24 },
  colQuestion: { flex: 1, paddingRight: 8 },
  colMarks: { width: 64, textAlign: "right" },
  colOutcome: { width: 84, textAlign: "right" },
  small: { color: MUTED, fontSize: SIZES.small, marginTop: 2 },
  footer: {
    position: "absolute",
    bottom: 28,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    color: MUTED,
    fontSize: 8,
  },
});

/** Text from a person, in any language: Bangla parts are drawn with the Bangla font. */
function Written({ children, size = "normal" }: { children: string; size?: Size }) {
  return pdfRuns(children).map((run, i) =>
    run.bangla ? (
      <Text key={i} style={{ fontFamily: `Bangla-${size}` }}>
        {run.text}
      </Text>
    ) : (
      run.text
    ),
  );
}

function answerText(item: { response: string; photoCount: number }): string {
  const photos =
    item.photoCount === 0
      ? null
      : `${item.photoCount} photo${item.photoCount === 1 ? "" : "s"} of handwritten work`;
  if (!item.response) return photos ? `(${photos})` : "(blank)";
  return truncate(item.response, 600) + (photos ? ` (and ${photos})` : "");
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>
        <Written>{value}</Written>
      </Text>
    </View>
  );
}

function ResultDocument({ slip }: { slip: ResultSlip }) {
  const outcome =
    OUTCOME_LABEL[
      resultOutcome({
        passed: slip.passed,
        status: slip.provisional ? "PROVISIONAL" : "FINAL",
        leftExam: slip.leftExam,
      })
    ];
  return (
    <Document title={`${slip.examTitle} — ${slip.studentName}`} author={APP_NAME}>
      <Page size="A4" style={styles.page}>
        <View style={styles.frame} fixed />
        <View style={styles.innerFrame} fixed />
        <View style={styles.head1}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt attribute */}
          <Image src={SEAL_PNG} style={styles.seal} />
          <View>
            <Text style={styles.university}>{UNIVERSITY_NAME}</Text>
            <Text style={styles.motto}>{UNIVERSITY_MOTTO}</Text>
          </View>
        </View>
        <Text style={styles.heading}>Exam Result</Text>
        <Text style={styles.powered}>Powered by {APP_NAME}</Text>
        <Text style={styles.title}>
          <Written size="title">{slip.examTitle}</Written>
        </Text>
        <Text style={styles.subtitle}>
          <Written>{slip.subject}</Written>
        </Text>

        <View style={styles.grid}>
          <Field label="Student" value={`${slip.studentName} (${slip.studentEmail})`} />
          <Field label="Attempt" value={`#${slip.attemptNo}`} />
          <Field label="Started" value={slip.startedAt} />
          <Field label="Finished" value={`${slip.submittedAt}${slip.endNote}`} />
        </View>

        <View style={styles.scoreBox}>
          <View>
            <Text style={styles.label}>{slip.provisional ? "Score so far" : "Score"}</Text>
            <Text style={styles.score}>
              {slip.provisional
                ? provisionalScoreText(slip.score, slip.maxScore)
                : `${slip.score} / ${slip.maxScore} (${slip.percentage}%)`}
            </Text>
          </View>
          <View>
            <Text style={[styles.label, { textAlign: "right" }]}>Outcome</Text>
            <Text style={[styles.outcome, { textAlign: "right" }]}>{outcome}</Text>
            <Text style={[styles.small, { textAlign: "right" }]}>Pass mark {slip.passMarks}</Text>
          </View>
        </View>
        <Text style={styles.note}>
          {breakdownText(slip.counts)}
          {slip.provisional
            ? " · Some answers are still waiting for a teacher, so the score may change."
            : ""}
        </Text>

        {slip.items ? (
          <View>
            <Text style={styles.sectionTitle}>Questions</Text>
            <View style={[styles.row, { paddingVertical: 4 }]} fixed>
              <Text style={[styles.head, styles.colNo]}>#</Text>
              <Text style={[styles.head, styles.colQuestion]}>QUESTION AND ANSWER</Text>
              <Text style={[styles.head, styles.colMarks]}>MARKS</Text>
              <Text style={[styles.head, styles.colOutcome]}>RESULT</Text>
            </View>
            {slip.items.map((item) => (
              <View key={item.number} style={styles.row} wrap={false}>
                <Text style={styles.colNo}>{item.number}</Text>
                <View style={styles.colQuestion}>
                  <Text>
                    <Written>{truncate(item.stem, 400)}</Written>
                  </Text>
                  <Text style={styles.small}>
                    Answer: <Written size="small">{answerText(item)}</Written>
                  </Text>
                  {item.feedback ? (
                    <Text style={styles.small}>
                      Feedback: <Written size="small">{truncate(item.feedback, 600)}</Written>
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.colMarks}>
                  {item.awarded === null ? "-" : item.awarded} / {item.marks}
                </Text>
                <Text style={styles.colOutcome}>{OUTCOME[item.outcome]}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>Generated {slip.generatedAt}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function renderResultPdf(slip: ResultSlip): Promise<Uint8Array<ArrayBuffer>> {
  await prepareBangla();
  const buffer = await renderToBuffer(<ResultDocument slip={slip} />);
  return new Uint8Array(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer,
  );
}
