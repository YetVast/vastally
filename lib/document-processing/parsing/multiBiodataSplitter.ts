export interface BiodataSegment {
  index: number;
  text: string;
  pageNumbers: number[];
  boundaryReason: string;
}

export interface MultiBiodataSplitResult {
  segments: BiodataSegment[];
  ambiguous: boolean;
  warnings: string[];
}

const STRONG_TITLE_START_REGEX =
  /^(?:personal\s+|marriage\s+|matrimonial\s+|candidate\s+|bride(?:'s)?\s+|groom(?:'s)?\s+)?bio[\s\-]*data(?:\s+(?:form|format|profile))?$/i;

const EXPLICIT_CANDIDATE_NAME_LINE_REGEX =
  /^(?:full\s*name|candidate\s*name|applicant\s*name|bride(?:'s)?\s*name|groom(?:'s)?\s*name|name\s*of\s*(?:the\s*)?candidate)\s*[:\-=]\s*(.+)$/i;

const HORIZONTAL_RULE_REGEX = /^(?:[=\-*_]{4,}|#{3,})$/;

const PAGE_MARKER_REGEX = /^---\s*Page\s*(\d+)\s*---$/i;

function extractPageNumbers(text: string): number[] {
  const nums = new Set<number>();
  for (const line of text.split("\n")) {
    const m = line.trim().match(PAGE_MARKER_REGEX);
    if (m) {
      const p = parseInt(m[1], 10);
      if (Number.isFinite(p) && p > 0) nums.add(p);
    }
  }
  return Array.from(nums).sort((a, b) => a - b);
}

function meaningfulContentLines(lines: string[]): number {
  return lines.filter((ln) => {
    const t = ln.trim();
    if (!t) return false;
    if (PAGE_MARKER_REGEX.test(t)) return false;
    if (HORIZONTAL_RULE_REGEX.test(t)) return false;
    return /[\p{L}\p{N}]/u.test(t);
  }).length;
}

function isRealCandidateNameLine(line: string): boolean {
  const trimmed = line.trim();
  if (/^(?:father|mother|brother|sister|uncle|aunt|grandfather|grandmother|employer|company|college|school|reference|spouse)/i.test(trimmed)) {
    return false;
  }
  return EXPLICIT_CANDIDATE_NAME_LINE_REGEX.test(trimmed);
}

/**
 * Splits extracted document text from PDF/Word documents into independent candidate
 * biodata segments ONLY when strong record boundaries are detected:
 * - Explicit horizontal record dividers (`===`, `---`, `***`, `___`)
 * - Repeated biodata title headings (`Bio-Data`, `Marriage Biodata`, etc.)
 * - Repeated explicit candidate name labels (`Candidate Name:`, `Bride Name:`, `Groom Name:`, `Full Name:`)
 *
 * Single multi-page biodatas (e.g. Page 1 Personal + Page 2 Education/Employment) remain intact as 1 segment.
 */
export function splitMultipleBiodatas(rawText: string): MultiBiodataSplitResult {
  const normalized = (rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) {
    return { segments: [], ambiguous: false, warnings: [] };
  }

  const lines = normalized.split("\n");
  const warnings: string[] = [];

  // Pass 1: Explicit horizontal divider blocks (e.g. `===`, `---`, `***`, `___`)
  const ruleGroups: string[][] = [[]];
  for (const line of lines) {
    if (HORIZONTAL_RULE_REGEX.test(line.trim())) {
      if (meaningfulContentLines(ruleGroups[ruleGroups.length - 1]) > 0) {
        ruleGroups.push([]);
      }
    } else {
      ruleGroups[ruleGroups.length - 1].push(line);
    }
  }
  const nonEmptyRuleGroups = ruleGroups.filter((g) => meaningfulContentLines(g) >= 2);
  if (nonEmptyRuleGroups.length >= 2) {
    // Split on explicit horizontal dividers when at least one block carries a candidate-name or biodata-title cue.
    // Single multi-page PDFs use "--- Page N ---" markers, which do NOT match HORIZONTAL_RULE_REGEX.
    const groupsWithNameCue = nonEmptyRuleGroups.filter((g) =>
      g.some((ln) => isRealCandidateNameLine(ln) || STRONG_TITLE_START_REGEX.test(ln.trim()))
    );
    if (groupsWithNameCue.length >= 1) {
      return {
        segments: nonEmptyRuleGroups.map((g, idx) => {
          const text = g.join("\n").trim();
          return {
            index: idx,
            text,
            pageNumbers: extractPageNumbers(text),
            boundaryReason: "divider_rule",
          };
        }),
        ambiguous: false,
        warnings,
      };
    }
  }

  // Pass 2: Multiple standalone biodata title headers separated by >= 2 content lines
  const titleSplitStarts: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cleaned = lines[i].trim().replace(/^[*=\-~_|:\s]+|[*=\-~_|:\s]+$/g, "").trim();
    if (STRONG_TITLE_START_REGEX.test(cleaned)) {
      const prevStart = titleSplitStarts[titleSplitStarts.length - 1];
      if (prevStart === undefined) {
        titleSplitStarts.push(i);
      } else {
        const between = lines.slice(prevStart + 1, i);
        if (meaningfulContentLines(between) >= 2) {
          titleSplitStarts.push(i);
        }
      }
    }
  }
  if (titleSplitStarts.length >= 2) {
    const segments: BiodataSegment[] = [];
    for (let s = 0; s < titleSplitStarts.length; s++) {
      const startIdx = s === 0 ? 0 : titleSplitStarts[s];
      const endIdx = s + 1 < titleSplitStarts.length ? titleSplitStarts[s + 1] : lines.length;
      const chunk = lines.slice(startIdx, endIdx).join("\n").trim();
      if (meaningfulContentLines(chunk.split("\n")) >= 2) {
        segments.push({
          index: segments.length,
          text: chunk,
          pageNumbers: extractPageNumbers(chunk),
          boundaryReason: "repeated_biodata_title",
        });
      }
    }
    if (segments.length >= 2) {
      return { segments, ambiguous: false, warnings };
    }
  }

  // Pass 3: Repeated explicit candidate-name labels (`Full Name:`, `Candidate Name:`, `Bride Name:`, `Groom Name:`)
  const candidateNameLines: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (isRealCandidateNameLine(lines[i])) {
      candidateNameLines.push(i);
    }
  }

  if (candidateNameLines.length >= 2) {
    // Check if there are multiple distinct names separated by >= 2 content lines
    const distinctNames = new Set(
      candidateNameLines.map((idx) => {
        const m = lines[idx].trim().match(EXPLICIT_CANDIDATE_NAME_LINE_REGEX);
        return (m?.[1] || "").trim().toLowerCase();
      })
    );
    const hasSubstantialSpacing = candidateNameLines.every((idx, pos) => {
      if (pos === 0) return true;
      const prev = candidateNameLines[pos - 1];
      return meaningfulContentLines(lines.slice(prev + 1, idx)) >= 2;
    });

    if (distinctNames.size >= 2 && hasSubstantialSpacing) {
      const segments: BiodataSegment[] = [];
      for (let s = 0; s < candidateNameLines.length; s++) {
        const startIdx = s === 0 ? 0 : candidateNameLines[s];
        const endIdx =
          s + 1 < candidateNameLines.length ? candidateNameLines[s + 1] : lines.length;
        const chunk = lines.slice(startIdx, endIdx).join("\n").trim();
        if (meaningfulContentLines(chunk.split("\n")) >= 2) {
          segments.push({
            index: segments.length,
            text: chunk,
            pageNumbers: extractPageNumbers(chunk),
            boundaryReason: "repeated_candidate_name_label",
          });
        }
      }
      if (segments.length >= 2) {
        return { segments, ambiguous: false, warnings };
      }
    } else if (distinctNames.size >= 2) {
      warnings.push(
        "Multiple candidate name labels appeared closely together without clear separators; kept together as one Draft for careful manual review."
      );
      return {
        segments: [
          {
            index: 0,
            text: normalized,
            pageNumbers: extractPageNumbers(normalized),
            boundaryReason: "ambiguous_single",
          },
        ],
        ambiguous: true,
        warnings,
      };
    }
  }

  return {
    segments: [
      {
        index: 0,
        text: normalized,
        pageNumbers: extractPageNumbers(normalized),
        boundaryReason: "single_document",
      },
    ],
    ambiguous: false,
    warnings,
  };
}
