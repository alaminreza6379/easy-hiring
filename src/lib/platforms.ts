export type PlatformBudgetTier = 'free_available' | 'freemium' | 'paid';

export interface PlatformRecord {
  id: string;
  name: string;
  officialUrl: string;
  description: string;
  supportedMarkets: string[];
  supportedCategories: string[];
  seniorityLevels: string[];
  companyTypes: string[];
  suggestedFormat: string;
  audienceDescription: string;
  integrationStatus: string;
  active: boolean;
  advantages?: string[];
  limitations?: string[];
  pricingNote?: string;
  supportedEmploymentTypes?: string[];
  budgetTier?: PlatformBudgetTier;
}

export interface JobMatchContext {
  country: string;
  department: string;
  seniority: string;
  workArrangement?: string;
  companyType?: string;
  isTechnical?: boolean;
  employmentType?: string;
  budget?: 'any' | 'free_low' | 'standard';
}

export interface PlatformRecommendation {
  platform: PlatformRecord;
  matchPoints: number;
  reasons: string[];
  suggestedPostingFormat: string;
  audience: string;
  advantages: string[];
  limitations: string[];
  pricingNote: string;
  budgetTier: PlatformBudgetTier;
}

export const DEFAULT_PLATFORM_CATALOG: Omit<PlatformRecord, 'id'>[] = [
  {
    name: 'LinkedIn',
    officialUrl: 'https://www.linkedin.com/jobs/',
    description: 'Global professional network suited for mid-to-senior corporate, technical, and leadership hiring.',
    supportedMarkets: ['Global', 'United States', 'United Kingdom', 'India', 'Europe', 'Remote'],
    supportedCategories: ['Engineering', 'Product', 'Design', 'Marketing', 'Sales', 'Operations', 'Finance', 'HR'],
    seniorityLevels: ['Junior', 'Mid-level', 'Senior', 'Staff', 'Lead', 'Manager', 'Director', 'Executive'],
    companyTypes: ['Startup', 'SMB', 'Enterprise', 'Agency'],
    suggestedFormat: 'Structured role post with 5–7 key responsibilities and clear must-have qualifications.',
    audienceDescription: 'Passive and active professionals across corporate, tech, and consulting sectors.',
    integrationStatus: 'recommendation_only',
    active: true,
    advantages: [
      'Large pool of passive and experienced professionals',
      'Strong employer-brand visibility and applicant profile context',
    ],
    limitations: [
      'Promoted placements can be costly for competitive tech roles',
      'High-volume posts often require careful screening for relevance',
    ],
    pricingNote: 'Offers limited free posting; promoted slots use variable daily budgets — confirm current rates on LinkedIn.',
    supportedEmploymentTypes: ['Full-time', 'Part-time', 'Contract', 'Internship'],
    budgetTier: 'freemium',
  },
  {
    name: 'Indeed',
    officialUrl: 'https://www.indeed.com/employers',
    description: 'Broad high-volume job board useful for active job seekers across regions and functions.',
    supportedMarkets: ['Global', 'United States', 'United Kingdom', 'Canada', 'India', 'Australia', 'Remote'],
    supportedCategories: ['Engineering', 'Operations', 'Sales', 'Marketing', 'Finance', 'HR', 'Support', 'Design'],
    seniorityLevels: ['Entry', 'Junior', 'Mid-level', 'Senior', 'Manager'],
    companyTypes: ['SMB', 'Enterprise', 'Agency', 'Startup'],
    suggestedFormat: 'Concise job-board format with scannable bullet points, location, and employment type.',
    audienceDescription: 'Active applicants searching directly by job title, city, and work arrangement.',
    integrationStatus: 'recommendation_only',
    active: true,
    advantages: [
      'High volume of active job seekers across locations',
      'Simple job-board search discovery for well-defined titles',
    ],
    limitations: [
      'Less targeted for niche senior or staff engineering roles',
      'May produce high application volume needing triage',
    ],
    pricingNote: 'Free basic listing may be available depending on region; sponsored reach varies — confirm on Indeed.',
    supportedEmploymentTypes: ['Full-time', 'Part-time', 'Contract', 'Internship'],
    budgetTier: 'freemium',
  },
  {
    name: 'Wellfound',
    officialUrl: 'https://wellfound.com/recruit',
    description: 'Startup-focused talent marketplace emphasizing equity transparency and product-building teams.',
    supportedMarkets: ['Global', 'United States', 'India', 'United Kingdom', 'Europe', 'Remote'],
    supportedCategories: ['Engineering', 'Product', 'Design', 'Marketing', 'Sales', 'Operations'],
    seniorityLevels: ['Junior', 'Mid-level', 'Senior', 'Staff', 'Lead', 'Head'],
    companyTypes: ['Startup', 'SMB'],
    suggestedFormat: 'Startup-friendly format highlighting engineering autonomy, product stage, and compensation band.',
    audienceDescription: 'Builders, early-stage engineers, and startup-oriented product designers.',
    integrationStatus: 'recommendation_only',
    active: true,
    advantages: [
      'Audience specifically interested in startup and product teams',
      'Structured compensation and equity expectations upfront',
    ],
    limitations: [
      'Smaller reach outside technology and startup hubs',
      'Less suited for traditional enterprise or non-tech roles',
    ],
    pricingNote: 'Basic startup job posts are commonly available; recruiting upgrades are paid — confirm on Wellfound.',
    supportedEmploymentTypes: ['Full-time', 'Contract', 'Internship'],
    budgetTier: 'freemium',
  },
  {
    name: 'Naukri',
    officialUrl: 'https://www.naukri.com/recruit/',
    description: 'Major recruitment marketplace serving employers hiring in India across technology and corporate roles.',
    supportedMarkets: ['India', 'Remote'],
    supportedCategories: ['Engineering', 'Operations', 'Finance', 'HR', 'Sales', 'Marketing', 'Support'],
    seniorityLevels: ['Entry', 'Junior', 'Mid-level', 'Senior', 'Lead', 'Manager', 'Director'],
    companyTypes: ['Enterprise', 'SMB', 'Agency', 'Startup'],
    suggestedFormat: 'Technical skill checklist paired with experience range and office/hybrid expectations.',
    audienceDescription: 'Broad active talent pool across Indian metros and IT hubs.',
    integrationStatus: 'recommendation_only',
    active: true,
    advantages: [
      'Extensive active candidate reach across Indian metro and IT hubs',
      'Strong skill- and experience-range filtering for recruiters',
    ],
    limitations: [
      'Primarily focused on the India job market',
      'High inbound volume often requires structured screening criteria',
    ],
    pricingNote: 'Typically requires paid employer posting plans or packages — confirm current pricing on Naukri.',
    supportedEmploymentTypes: ['Full-time', 'Part-time', 'Contract', 'Internship'],
    budgetTier: 'paid',
  },
  {
    name: 'Instahyre',
    officialUrl: 'https://www.instahyre.com/employers/',
    description: 'Curated tech and product hiring platform focused primarily on Indian startups and engineering teams.',
    supportedMarkets: ['India', 'Remote'],
    supportedCategories: ['Engineering', 'Product', 'Design', 'Marketing', 'Data'],
    seniorityLevels: ['Mid-level', 'Senior', 'Staff', 'Lead', 'Manager'],
    companyTypes: ['Startup', 'SMB', 'Enterprise'],
    suggestedFormat: 'Technical role summary detailing core stack, scale challenges, and team structure.',
    audienceDescription: 'Experienced software engineers, backend specialists, and product hires in India.',
    integrationStatus: 'recommendation_only',
    active: true,
    advantages: [
      'Curated focus on software engineering and product roles in India',
      'Higher average technical relevance than generic boards',
    ],
    limitations: [
      'Narrow geographic and functional coverage outside Indian tech',
      'Smaller pool for entry-level or non-technical roles',
    ],
    pricingNote: 'Subscription-based employer pricing applies — confirm current plans on Instahyre.',
    supportedEmploymentTypes: ['Full-time', 'Contract'],
    budgetTier: 'paid',
  },
  {
    name: 'Company Career Website',
    officialUrl: 'https://schema.org/JobPosting',
    description: 'Your own branded careers page acting as the canonical source of truth for applicants and referrals.',
    supportedMarkets: ['Global', 'United States', 'United Kingdom', 'India', 'Europe', 'Canada', 'Remote'],
    supportedCategories: ['Engineering', 'Product', 'Design', 'Marketing', 'Sales', 'Operations', 'Finance', 'HR', 'Support', 'Data'],
    seniorityLevels: ['Entry', 'Junior', 'Mid-level', 'Senior', 'Staff', 'Lead', 'Manager', 'Director', 'Executive'],
    companyTypes: ['Startup', 'SMB', 'Enterprise', 'Agency'],
    suggestedFormat: 'Full editorial role specification with structured JobPosting metadata and direct apply steps.',
    audienceDescription: 'Direct brand followers, referred candidates, and organic search visitors.',
    integrationStatus: 'recommendation_only',
    active: true,
    advantages: [
      'Zero listing fees and complete control over brand messaging',
      'Serves as the canonical application link for referrals and social posts',
    ],
    limitations: [
      'Limited organic traffic without external distribution or SEO',
      'Requires your team to maintain structured JobPosting markup',
    ],
    pricingNote: 'No external board fee — hosted on your own website.',
    supportedEmploymentTypes: ['Full-time', 'Part-time', 'Contract', 'Internship'],
    budgetTier: 'free_available',
  },
  {
    name: 'Hacker News / Niche Communities',
    officialUrl: 'https://news.ycombinator.com/jobs',
    description: 'Developer-focused communities and engineering newsletters suited for specialized technical roles.',
    supportedMarkets: ['Global', 'United States', 'Europe', 'Remote'],
    supportedCategories: ['Engineering', 'Data', 'Product'],
    seniorityLevels: ['Mid-level', 'Senior', 'Staff', 'Lead'],
    companyTypes: ['Startup', 'SMB'],
    suggestedFormat: 'Plain-text technical summary stating stack, location/remote policy, and engineering problem.',
    audienceDescription: 'High-signal software engineers who value direct technical clarity over marketing copy.',
    integrationStatus: 'recommendation_only',
    active: true,
    advantages: [
      'Reaches experienced engineers who skip mainstream job boards',
      'Community threads are often free to post in',
    ],
    limitations: [
      'Strict formatting rules and monthly posting cadence (e.g., Who is Hiring)',
      'Low suitability for non-technical or high-volume general hiring',
    ],
    pricingNote: 'Community threads are generally free; some curated niche newsletters charge per issue — verify directly.',
    supportedEmploymentTypes: ['Full-time', 'Contract'],
    budgetTier: 'free_available',
  },
];

const DEFAULT_META_BY_NAME = new Map(
  DEFAULT_PLATFORM_CATALOG.map((p) => [p.name.toLowerCase(), p]),
);

const DEFAULT_PRICING_NOTE =
  'Pricing varies by region and plan — confirm current rates on the official website.';

export function recommendPlatforms(
  catalog: PlatformRecord[],
  context: JobMatchContext,
): PlatformRecommendation[] {
  const normCountry = (context.country || '').toLowerCase();
  const normDept = (context.department || '').toLowerCase();
  const normSeniority = (context.seniority || '').toLowerCase();
  const normCompany = (context.companyType || '').toLowerCase();
  const normEmployment = (context.employmentType || '').toLowerCase();
  const budgetPref = context.budget || 'any';
  const isRemote = (context.workArrangement || '').toLowerCase().includes('remote');

  return catalog
    .filter((p) => p.active)
    .map((platform) => {
      const fallback = DEFAULT_META_BY_NAME.get(platform.name.toLowerCase());
      const advantages =
        platform.advantages && platform.advantages.length > 0
          ? platform.advantages
          : fallback?.advantages || ['Supports targeted publishing for relevant openings'];
      const limitations =
        platform.limitations && platform.limitations.length > 0
          ? platform.limitations
          : fallback?.limitations || ['Manual posting required — no automatic publishing integration'];
      const pricingNote = platform.pricingNote || fallback?.pricingNote || DEFAULT_PRICING_NOTE;
      const supportedEmploymentTypes =
        platform.supportedEmploymentTypes && platform.supportedEmploymentTypes.length > 0
          ? platform.supportedEmploymentTypes
          : fallback?.supportedEmploymentTypes || ['Full-time', 'Contract'];
      const budgetTier: PlatformBudgetTier = platform.budgetTier || fallback?.budgetTier || 'freemium';

      let score = 0;
      const reasons: string[] = [];

      const marketsLower = platform.supportedMarkets.map((m) => m.toLowerCase());
      if (
        normCountry &&
        marketsLower.some((m) => m === normCountry || normCountry.includes(m) || m.includes(normCountry))
      ) {
        score += 3;
        reasons.push(`Covers ${context.country} directly`);
      } else if (marketsLower.includes('global')) {
        score += 2;
        reasons.push('Supports international hiring across markets');
      }
      if (isRemote && marketsLower.includes('remote')) {
        score += 1;
        reasons.push('Strong fit for remote role discovery');
      }

      const categoriesLower = platform.supportedCategories.map((c) => c.toLowerCase());
      if (normDept && categoriesLower.some((c) => normDept.includes(c) || c.includes(normDept))) {
        score += 3;
        reasons.push(`Relevant for ${context.department} positions`);
      } else if (context.isTechnical && categoriesLower.includes('engineering')) {
        score += 2;
        reasons.push('Relevant for technical engineering hiring');
      }

      const seniorityLower = platform.seniorityLevels.map((s) => s.toLowerCase());
      if (normSeniority && seniorityLower.some((s) => normSeniority.includes(s) || s.includes(normSeniority))) {
        score += 2;
        reasons.push(`Aligned with ${context.seniority} level candidates`);
      }

      const companyLower = platform.companyTypes.map((t) => t.toLowerCase());
      if (normCompany && companyLower.some((t) => normCompany.includes(t) || t.includes(normCompany))) {
        score += 1;
        reasons.push(`Commonly used by ${context.companyType} hiring teams`);
      }

      if (
        normEmployment &&
        supportedEmploymentTypes.some((e) => e.toLowerCase() === normEmployment)
      ) {
        score += 1;
        reasons.push(`Supports ${context.employmentType} listings`);
      }

      if (budgetPref === 'free_low') {
        if (budgetTier === 'free_available') {
          score += 2;
          reasons.push('Strong fit for free or low-budget distribution');
        } else if (budgetTier === 'freemium') {
          score += 1;
          reasons.push('Offers entry/free posting tier options');
        } else {
          score -= 1;
        }
      }

      if (reasons.length === 0) {
        reasons.push('General recruitment channel option');
      }

      return {
        platform,
        matchPoints: score,
        reasons,
        suggestedPostingFormat: platform.suggestedFormat,
        audience: platform.audienceDescription,
        advantages,
        limitations,
        pricingNote,
        budgetTier,
      };
    })
    .filter((rec) => rec.matchPoints >= 3)
    .sort((a, b) => b.matchPoints - a.matchPoints || a.platform.name.localeCompare(b.platform.name));
}
