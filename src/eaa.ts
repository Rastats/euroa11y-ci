// Deterministic European Accessibility Act (Directive (EU) 2019/882) scope checker for consumer services.
// Informational reading only, not legal advice.

export const EAA_SECTORS = [
  "e_commerce",
  "consumer_banking",
  "e_books",
  "electronic_communications",
  "audiovisual_media_access",
  "passenger_transport",
  "urban_regional_transport",
  "other",
] as const;

export type EaaSector = (typeof EAA_SECTORS)[number];

export interface EaaInput {
  sector: EaaSector;
  sellsToEuConsumers: boolean;
  publicBody?: boolean;
  employees?: number;
  annualTurnoverEur?: number;
  balanceSheetEur?: number;
}

export const EAA_VERDICTS = [
  "in_scope",
  "terminals_only",
  "exempt_microenterprise",
  "out_of_scope",
  "public_sector_other_law",
  "need_more_info",
] as const;

export type EaaVerdict = (typeof EAA_VERDICTS)[number];

export interface EaaResult {
  verdict: EaaVerdict;
  reasons: string[];
  keyDates: string[];
  sources: Array<{ label: string; url: string }>;
  disclaimer: string;
}

const MICRO_EMPLOYEES = 10;
const MICRO_FINANCIAL_EUR = 2_000_000;

const SECTOR_LABELS: Record<Exclude<EaaSector, "other">, string> = {
  e_commerce: "e-commerce services",
  consumer_banking: "consumer banking services",
  e_books: "e-books and dedicated software",
  electronic_communications: "electronic communications services (excluding machine-to-machine transmission)",
  audiovisual_media_access: "services providing access to audiovisual media services",
  passenger_transport: "elements of air, bus, rail and waterborne passenger transport services",
  urban_regional_transport: "urban, suburban and regional transport services",
};

const SOURCES = [
  {
    label: "Directive (EU) 2019/882, art. 2, 3, 4, 31 and 32, recitals 35, 46 and 53 (EUR-Lex)",
    url: "https://eur-lex.europa.eu/eli/dir/2019/882/oj/eng",
  },
  {
    label: "Commission Recommendation 2003/361/EC, microenterprise definition (EUR-Lex)",
    url: "https://eur-lex.europa.eu/eli/reco/2003/361/oj/eng",
  },
  {
    label: "Directive (EU) 2016/2102, Web Accessibility Directive for public-sector bodies (EUR-Lex)",
    url: "https://eur-lex.europa.eu/eli/dir/2016/2102/oj/eng",
  },
];

const KEY_DATES = [
  "28 June 2025: EAA accessibility requirements apply to covered consumer services (art. 31(2)).",
  "Service contracts agreed before 28 June 2025 may continue unchanged until expiry, up to 5 years (art. 32(1)).",
  "28 June 2030: end of transitional period for lawfully pre-used products in service delivery (art. 32(1)).",
];

const DISCLAIMER =
  "Informational reading of Directive (EU) 2019/882, not legal advice. National transpositions add local enforcement rules and penalties.";

function makeResult(verdict: EaaVerdict, reasons: string[]): EaaResult {
  return { verdict, reasons, keyDates: KEY_DATES, sources: SOURCES, disclaimer: DISCLAIMER };
}

export function checkEaaScope(input: EaaInput): EaaResult {
  if (!input.sellsToEuConsumers) {
    if (input.publicBody) {
      return makeResult("public_sector_other_law", [
        "Not offered to EU consumers under the EAA, but EU public-sector bodies remain subject to the Web Accessibility Directive (EU) 2016/2102.",
      ]);
    }
    return makeResult("out_of_scope", [
      "The European Accessibility Act applies to covered services provided to consumers in the European Union (art. 2(2)).",
    ]);
  }

  if (input.sector === "other") {
    if (input.publicBody) {
      return makeResult("public_sector_other_law", [
        "Service sector is outside the EAA list (art. 2(2)), while public-sector websites and apps fall under Directive (EU) 2016/2102.",
      ]);
    }
    return makeResult("out_of_scope", [
      "The EAA covers listed consumer services only: e-commerce, consumer banking, e-books, electronic communications, audiovisual media access, and passenger transport (art. 2(2)).",
      "If consumers can order, book, or subscribe online, re-check with sector 'e_commerce' (art. 3(30)).",
    ]);
  }

  if (input.sector === "urban_regional_transport") {
    return makeResult("terminals_only", [
      "For urban, suburban and regional transport, the EAA covers interactive self-service terminals located in the EU (art. 2(2)(c)(v)), not the website or app alone.",
      "If the website or app sells tickets or passes to consumers, that part is an e-commerce service (art. 3(30), recital 35).",
    ]);
  }

  const sectorLabel = SECTOR_LABELS[input.sector];
  const publicNote = input.publicBody
    ? "Public-sector bodies fall under Directive (EU) 2016/2102 and must also comply with the EAA when offering a covered consumer service (recital 46)."
    : undefined;

  if (input.publicBody) {
    return makeResult("in_scope", [
      `Covers ${sectorLabel} offered to EU consumers (art. 2(2)).`,
      publicNote!,
    ]);
  }

  const hasEmployees = typeof input.employees === "number" && Number.isFinite(input.employees) && input.employees >= 0;
  const hasTurnover =
    typeof input.annualTurnoverEur === "number" && Number.isFinite(input.annualTurnoverEur) && input.annualTurnoverEur >= 0;
  const hasBalance =
    typeof input.balanceSheetEur === "number" && Number.isFinite(input.balanceSheetEur) && input.balanceSheetEur >= 0;

  if (hasEmployees && input.employees! >= MICRO_EMPLOYEES) {
    return makeResult("in_scope", [
      `Covers ${sectorLabel} offered to EU consumers (art. 2(2)).`,
      `With ${input.employees} employees (>= 10), the microenterprise exemption (art. 3(23), art. 4(5)) does not apply.`,
    ]);
  }

  if (hasTurnover && hasBalance && input.annualTurnoverEur! > MICRO_FINANCIAL_EUR && input.balanceSheetEur! > MICRO_FINANCIAL_EUR) {
    return makeResult("in_scope", [
      `Covers ${sectorLabel} offered to EU consumers (art. 2(2)).`,
      "Both annual turnover and balance sheet exceed EUR 2 million, so the microenterprise exemption does not apply.",
    ]);
  }

  if (
    hasEmployees &&
    input.employees! < MICRO_EMPLOYEES &&
    ((hasTurnover && input.annualTurnoverEur! <= MICRO_FINANCIAL_EUR) ||
      (hasBalance && input.balanceSheetEur! <= MICRO_FINANCIAL_EUR))
  ) {
    return makeResult("exempt_microenterprise", [
      `Sector (${sectorLabel}) is covered by the EAA, but microenterprises providing services are exempt (art. 3(23), art. 4(5)): fewer than 10 persons and annual turnover or balance sheet <= EUR 2 million.`,
      "Note: partner and linked enterprises count toward headcount and financial totals (Recommendation 2003/361/EC, recital 53).",
    ]);
  }

  return makeResult("need_more_info", [
    `Sector (${sectorLabel}) offered to EU consumers is in the EAA scope (art. 2(2)).`,
    "Provide headcount (--employees) and annual turnover (--turnover) or balance sheet (--balance-sheet) in EUR to determine whether the microenterprise exemption (< 10 persons and <= EUR 2M) applies.",
  ]);
}
