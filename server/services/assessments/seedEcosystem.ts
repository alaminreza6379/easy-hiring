import { eq } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  applicantProfiles,
  assessmentQuestions,
  assessmentTemplates,
  companyProfiles,
  companyVerificationRecords,
  jobs,
  practicalChallengeTemplates,
  users,
  workspaces,
  workspaceMembers,
} from '../../../src/db/schema.ts';
import { SEED_PRACTICAL_CHALLENGES, SEED_QUESTIONS } from './questionBankData.ts';

let seededOnce = false;

export async function ensureEcosystemSeeded(): Promise<void> {
  if (seededOnce) return;
  try {
    // 1. Seed 100 original questions if system questions are empty
    const existingQuestions = await db
      .select({ id: assessmentQuestions.id })
      .from(assessmentQuestions)
      .where(eq(assessmentQuestions.isSystem, true))
      .limit(1);

    if (existingQuestions.length === 0) {
      await db.insert(assessmentQuestions).values(
        SEED_QUESTIONS.map((q) => ({
          workspaceId: null,
          isSystem: true,
          discipline: q.discipline,
          subject: q.subject,
          role: q.role,
          seniorityLevel: q.seniorityLevel,
          questionType: q.questionType,
          difficulty: q.difficulty,
          questionTitle: q.questionTitle,
          questionText: q.questionText,
          inputFormat: q.inputFormat ?? null,
          expectedOutput: q.expectedOutput ?? null,
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          starterCode: q.starterCode ?? {},
          timeLimitSeconds: q.timeLimitSeconds,
          points: q.points,
          tags: q.tags,
          programmingLanguage: q.programmingLanguage ?? null,
          publicTestCases: q.publicTestCases ?? [],
          hiddenTestCases: q.hiddenTestCases ?? [],
          active: true,
        })),
      );
      console.log(`Seeded ${SEED_QUESTIONS.length} original engineering assessment questions.`);
    }

    // 2. Seed practical challenge templates
    let challenges = await db
      .select()
      .from(practicalChallengeTemplates)
      .where(eq(practicalChallengeTemplates.isSystem, true));

    if (challenges.length === 0) {
      challenges = await db
        .insert(practicalChallengeTemplates)
        .values(
          SEED_PRACTICAL_CHALLENGES.map((c) => ({
            workspaceId: null,
            isSystem: true,
            discipline: c.discipline,
            role: c.role,
            title: c.title,
            description: c.description,
            requirements: c.requirements,
            durationSeconds: c.durationSeconds,
            supportedLanguages: c.supportedLanguages,
            defaultLanguage: c.defaultLanguage,
            starterFiles: c.starterFiles,
            evaluationCriteria: c.evaluationCriteria,
            submissionFormat: c.submissionFormat,
            active: true,
          })),
        )
        .returning();
    }

    const challengeByDiscipline = new Map<string, string>();
    for (const c of challenges) {
      challengeByDiscipline.set(c.discipline, c.id);
    }

    // 3. Seed assessment templates
    let templates = await db
      .select()
      .from(assessmentTemplates)
      .where(eq(assessmentTemplates.isSystem, true));

    if (templates.length === 0) {
      const sweChallengeId = challengeByDiscipline.get('Software Engineering') ?? null;
      templates = await db
        .insert(assessmentTemplates)
        .values([
          {
            isSystem: true,
            discipline: 'Software Engineering',
            role: 'Software Engineer',
            assessmentName: 'Software Engineering — Graduate Screening',
            description: '30-minute structured screening covering core data structures, problem-solving, and OOP fundamentals.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Beginner',
            programmingLanguages: ['java', 'python', 'javascript', 'cpp'],
            maturityStatus: 'full',
            practicalTaskTemplateId: sweChallengeId,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Data Structures & Algorithms', durationSeconds: 600, subjects: ['Arrays', 'Strings', 'Hash Maps', 'Binary Search', 'Data Structures'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq', 'coding'] },
              { slotIndex: 2, label: 'Problem-Solving & Debugging', durationSeconds: 600, subjects: ['Algorithms', 'Recursion', 'Sorting', 'Time Complexity'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq', 'debugging', 'coding'] },
              { slotIndex: 3, label: 'OOP & Core Engineering', durationSeconds: 600, subjects: ['Object-Oriented Programming', 'Java Fundamentals', 'Database Fundamentals'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq', 'technical_reasoning'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Software Engineering',
            role: 'Backend Developer',
            assessmentName: 'Software Engineering — Backend Developer',
            description: '30-minute backend assessment emphasizing databases, API design, concurrency, and algorithmic problem-solving.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Intermediate',
            programmingLanguages: ['java', 'python', 'javascript', 'cpp'],
            maturityStatus: 'full',
            practicalTaskTemplateId: sweChallengeId,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Algorithmic Reasoning', durationSeconds: 600, subjects: ['Arrays', 'Hash Maps', 'Graphs', 'Dynamic Programming', 'Binary Search'], difficulties: ['Intermediate', 'Advanced'], questionTypes: ['mcq', 'coding'] },
              { slotIndex: 2, label: 'Databases & API Design', durationSeconds: 600, subjects: ['Database Fundamentals', 'API Design', 'Computer Networks'], difficulties: ['Intermediate'], questionTypes: ['mcq', 'multi_select', 'technical_reasoning'] },
              { slotIndex: 3, label: 'Concurrency & Systems', durationSeconds: 600, subjects: ['Concurrency', 'System Design Fundamentals', 'Operating Systems'], difficulties: ['Intermediate', 'Advanced'], questionTypes: ['mcq', 'technical_reasoning'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Software Engineering',
            role: 'Java Developer',
            assessmentName: 'Software Engineering — Java Developer',
            description: '30-minute Java screening testing collections, OOP design, concurrency, and debugging.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Intermediate',
            programmingLanguages: ['java'],
            maturityStatus: 'full',
            practicalTaskTemplateId: sweChallengeId,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Java Fundamentals', durationSeconds: 600, subjects: ['Java Fundamentals', 'Hash Maps'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq', 'technical_reasoning'] },
              { slotIndex: 2, label: 'OOP & Design', durationSeconds: 600, subjects: ['Object-Oriented Programming'], difficulties: ['Intermediate'], questionTypes: ['mcq', 'multi_select', 'technical_reasoning'] },
              { slotIndex: 3, label: 'Algorithms & Debugging', durationSeconds: 600, subjects: ['Arrays', 'Algorithms', 'Java Fundamentals'], difficulties: ['Intermediate', 'Advanced'], questionTypes: ['debugging', 'coding', 'mcq'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Software Engineering',
            role: 'Frontend Developer',
            assessmentName: 'Software Engineering — Frontend Developer',
            description: '30-minute screening focused on UI architecture, web security, API integration, and algorithmic fundamentals.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Intermediate',
            programmingLanguages: ['javascript', 'python'],
            maturityStatus: 'full',
            practicalTaskTemplateId: sweChallengeId,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Frontend Fundamentals', durationSeconds: 600, subjects: ['Frontend Fundamentals', 'API Design'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq'] },
              { slotIndex: 2, label: 'Algorithms & Strings', durationSeconds: 600, subjects: ['Strings', 'Arrays', 'Hash Maps'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq', 'coding'] },
              { slotIndex: 3, label: 'Security & API Reliability', durationSeconds: 600, subjects: ['API Design', 'Time Complexity'], difficulties: ['Intermediate'], questionTypes: ['mcq', 'technical_reasoning'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Software Engineering',
            role: 'Senior Engineer',
            assessmentName: 'Software Engineering — Senior Engineer',
            description: '30-minute senior evaluation emphasizing distributed reliability, concurrency, databases, and design trade-offs.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Advanced',
            programmingLanguages: ['java', 'python', 'javascript', 'cpp'],
            maturityStatus: 'full',
            practicalTaskTemplateId: sweChallengeId,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Distributed Architecture', durationSeconds: 600, subjects: ['System Design Fundamentals', 'Concurrency'], difficulties: ['Advanced', 'Intermediate'], questionTypes: ['mcq', 'technical_reasoning'] },
              { slotIndex: 2, label: 'Data & Reliability', durationSeconds: 600, subjects: ['Database Fundamentals', 'API Design'], difficulties: ['Advanced', 'Intermediate'], questionTypes: ['mcq', 'technical_reasoning'] },
              { slotIndex: 3, label: 'Algorithms & Scale', durationSeconds: 600, subjects: ['Graphs', 'Dynamic Programming', 'Data Structures'], difficulties: ['Advanced', 'Intermediate'], questionTypes: ['mcq', 'coding', 'technical_reasoning'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Computer Science and Information Technology',
            role: 'CS Graduate',
            assessmentName: 'CS & IT — Core Fundamentals',
            description: 'Extensible CS/IT screening template covering architecture, OS, networks, databases, and security.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Intermediate',
            programmingLanguages: ['java', 'python', 'cpp'],
            maturityStatus: 'extensible_template',
            practicalTaskTemplateId: null,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Systems & Architecture', durationSeconds: 600, subjects: ['Computer Architecture', 'Operating Systems'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq'] },
              { slotIndex: 2, label: 'Networking & Security', durationSeconds: 600, subjects: ['Computer Networks', 'Information Security'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq', 'technical_reasoning'] },
              { slotIndex: 3, label: 'Databases & Theory', durationSeconds: 600, subjects: ['Database Theory', 'Theory of Computation', 'Algorithms'], difficulties: ['Intermediate', 'Advanced'], questionTypes: ['mcq'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Electrical Engineering',
            role: 'Electrical Engineer',
            assessmentName: 'Electrical Engineering — Fundamentals Template',
            description: 'Extensible screening covering circuits, power systems, machines, protection, and power electronics.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Intermediate',
            programmingLanguages: [],
            maturityStatus: 'extensible_template',
            practicalTaskTemplateId: challengeByDiscipline.get('Electrical Engineering') ?? null,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Circuit Analysis', durationSeconds: 600, subjects: ['Circuit Analysis'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq'] },
              { slotIndex: 2, label: 'Power & Machines', durationSeconds: 600, subjects: ['Power Systems', 'Machines', 'Power Electronics'], difficulties: ['Intermediate', 'Advanced'], questionTypes: ['mcq'] },
              { slotIndex: 3, label: 'Protection & Design', durationSeconds: 600, subjects: ['Protection', 'Control Systems', 'Power Distribution'], difficulties: ['Intermediate'], questionTypes: ['mcq', 'engineering_calculation'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Electronics and Communication Engineering',
            role: 'Electronics Engineer',
            assessmentName: 'Electronics & Communication — Fundamentals Template',
            description: 'Extensible screening covering digital logic, signals, analog circuits, and embedded systems.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Intermediate',
            programmingLanguages: [],
            maturityStatus: 'extensible_template',
            practicalTaskTemplateId: challengeByDiscipline.get('Electronics and Communication Engineering') ?? null,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Digital Logic & Signals', durationSeconds: 600, subjects: ['Digital Logic', 'Signal Processing'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq'] },
              { slotIndex: 2, label: 'Analog & Embedded', durationSeconds: 600, subjects: ['Analog Electronics', 'Embedded Systems'], difficulties: ['Intermediate'], questionTypes: ['mcq'] },
              { slotIndex: 3, label: 'Communication Diagnostics', durationSeconds: 600, subjects: ['Communication Systems', 'Embedded Systems'], difficulties: ['Intermediate', 'Advanced'], questionTypes: ['debugging', 'mcq'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Mechanical Engineering',
            role: 'Mechanical Engineer',
            assessmentName: 'Mechanical Engineering — Fundamentals Template',
            description: 'Extensible screening covering mechanics, thermodynamics, fluids, heat transfer, and manufacturing.',
            durationSeconds: 1800,
            questionCount: 3,
            difficulty: 'Intermediate',
            programmingLanguages: [],
            maturityStatus: 'extensible_template',
            practicalTaskTemplateId: challengeByDiscipline.get('Mechanical Engineering') ?? null,
            questionSelectionRules: [
              { slotIndex: 1, label: 'Mechanics & Materials', durationSeconds: 600, subjects: ['Mechanics of Materials', 'Manufacturing'], difficulties: ['Beginner', 'Intermediate'], questionTypes: ['mcq'] },
              { slotIndex: 2, label: 'Thermo & Fluids', durationSeconds: 600, subjects: ['Thermodynamics', 'Fluid Mechanics', 'Heat Transfer'], difficulties: ['Intermediate'], questionTypes: ['mcq'] },
              { slotIndex: 3, label: 'Mechanical Design Reasoning', durationSeconds: 600, subjects: ['Mechanical Design'], difficulties: ['Intermediate'], questionTypes: ['engineering_calculation', 'mcq'] },
            ],
          },
          {
            isSystem: true,
            discipline: 'Civil Engineering',
            role: 'Structural Engineer',
            assessmentName: 'Civil Engineering — Starter Template',
            description: 'Extensible template ready for civil/structural engineering organizations adding discipline-specific question banks.',
            durationSeconds: 1800,
            questionCount: 0,
            difficulty: 'Intermediate',
            programmingLanguages: [],
            maturityStatus: 'extensible_template',
            practicalTaskTemplateId: challengeByDiscipline.get('Civil Engineering') ?? null,
            questionSelectionRules: [],
          },
        ])
        .returning();
    }

    // 4. Seed one clearly labeled VERIFIED DEMONSTRATION COMPANY & public engineering roles
    const existingDemoCompany = await db
      .select({ id: companyProfiles.id })
      .from(companyProfiles)
      .where(eq(companyProfiles.isDemo, true))
      .limit(1);

    if (existingDemoCompany.length === 0) {
      const demoOwnerEmail = 'demo.owner@northstarlabs.example';
      const [demoUser] = await db
        .insert(users)
        .values({
          uid: 'demo-company-owner-northstar',
          email: demoOwnerEmail,
          fullName: 'Elena Vance (Demo)',
          emailVerified: true,
          primaryRole: 'COMPANY_OWNER',
          authProvider: 'demo_seed',
        })
        .onConflictDoNothing()
        .returning();

      const ownerUser =
        demoUser ||
        (await db.select().from(users).where(eq(users.uid, 'demo-company-owner-northstar')).limit(1))[0];

      if (ownerUser) {
        const [demoWs] = await db
          .insert(workspaces)
          .values({
            name: 'Northstar Engineering Labs (Demo)',
            slug: 'northstar-labs-demo',
            organizationType: 'Company',
            country: 'United States',
            website: 'https://northstarlabs.example',
            industry: 'Cloud Software',
            contactEmail: demoOwnerEmail,
            description: 'Clearly labeled synthetic demonstration company showcasing verified public engineering roles on EasyHiring.',
            teamSize: '50-200',
            createdBy: ownerUser.id,
          })
          .onConflictDoNothing()
          .returning();

        const wsRow =
          demoWs ||
          (await db.select().from(workspaces).where(eq(workspaces.slug, 'northstar-labs-demo')).limit(1))[0];

        if (wsRow) {
          await db
            .insert(workspaceMembers)
            .values({ workspaceId: wsRow.id, userId: ownerUser.id, role: 'OWNER', status: 'active' })
            .onConflictDoNothing();

          const [cp] = await db
            .insert(companyProfiles)
            .values({
              workspaceId: wsRow.id,
              legalName: 'Northstar Engineering Labs Inc. (Demo)',
              website: 'https://northstarlabs.example',
              corporateEmail: demoOwnerEmail,
              emailDomain: 'northstarlabs.example',
              domainMatchesWebsite: true,
              contactName: 'Elena Vance (Demo)',
              designation: 'VP of Engineering',
              country: 'United States',
              industry: 'Cloud Infrastructure & SaaS',
              companySize: '50-200',
              contactPhone: '+1 555-0100',
              verificationStatus: 'verified',
              emailVerifiedAt: new Date(),
              domainVerifiedAt: new Date(),
              verifiedAt: new Date(),
              isDemo: true,
            })
            .onConflictDoNothing()
            .returning();

          if (cp) {
            await db.insert(companyVerificationRecords).values({
              companyProfileId: cp.id,
              method: 'demo_verification',
              status: 'passed',
              details: 'Synthetic verified demonstration company seeded for public job discovery.',
            });
          }

          const backendTemplate = templates.find((t) => t.assessmentName.includes('Backend Developer'));
          const graduateTemplate = templates.find((t) => t.assessmentName.includes('Graduate Screening'));
          const javaTemplate = templates.find((t) => t.assessmentName.includes('Java Developer'));
          const sweChallengeId = challengeByDiscipline.get('Software Engineering') ?? null;
          const eeTemplate = templates.find((t) => t.discipline === 'Electrical Engineering');

          const deadline = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000);

          await db.insert(jobs).values([
            {
              workspaceId: wsRow.id,
              title: 'Senior Backend Engineer — Distributed APIs',
              department: 'Platform Engineering',
              discipline: 'Software Engineering',
              employmentType: 'Full-time',
              workArrangement: 'Remote',
              location: 'Austin, TX / Remote',
              seniority: 'Senior',
              description:
                'Design resilient multi-tenant REST APIs, optimize PostgreSQL schemas, and build evidence-driven hiring services powering thousands of engineering evaluations.',
              responsibilities:
                'Architect scalable API services; optimize database indexing and transactions; review technical designs; mentor engineers on testing and reliability.',
              requiredSkills: ['Java or TypeScript', 'PostgreSQL', 'REST API Design', 'Concurrency', 'Automated Testing'],
              preferredSkills: ['Distributed Queues', 'Docker', 'System Observability'],
              experienceRange: '4+ years',
              salaryRange: '$135,000 – $165,000 (Illustrative Demo)',
              benefits: 'Health coverage, remote-first flexibility, annual learning stipend.',
              status: 'active',
              isPublic: true,
              isDemo: true,
              applicationDeadline: deadline,
              assessmentTemplateId: backendTemplate?.id ?? null,
              practicalChallengeId: sweChallengeId,
              minEducation: 'B.S. in Computer Science or equivalent practical experience',
              eligibilityNotes: 'Open to candidates with strong production backend evidence.',
              createdBy: ownerUser.id,
            },
            {
              workspaceId: wsRow.id,
              title: 'Software Engineer — Java Platform',
              department: 'Core Services',
              discipline: 'Software Engineering',
              employmentType: 'Full-time',
              workArrangement: 'Hybrid',
              location: 'Bengaluru, India',
              seniority: 'Mid-level',
              description:
                'Build high-throughput Java services with clean object-oriented design, strict validation, and observable production workflows.',
              responsibilities:
                'Implement core backend modules in Java; maintain SQL schemas; participate in design reviews; write comprehensive unit tests.',
              requiredSkills: ['Java', 'Object-Oriented Programming', 'SQL', 'Collections & Concurrency'],
              preferredSkills: ['Spring Boot', 'Docker', 'CI/CD'],
              experienceRange: '2–5 years',
              salaryRange: '₹18L – ₹28L (Illustrative Demo)',
              benefits: 'Flexible hybrid schedule, health insurance, mentoring program.',
              status: 'active',
              isPublic: true,
              isDemo: true,
              applicationDeadline: deadline,
              assessmentTemplateId: javaTemplate?.id ?? null,
              practicalChallengeId: sweChallengeId,
              minEducation: 'Open to undergraduate degree holders & equivalent experience',
              eligibilityNotes: 'Assessed primarily on technical screening and practical Java challenge.',
              createdBy: ownerUser.id,
            },
            {
              workspaceId: wsRow.id,
              title: 'Software Engineering Graduate Intern',
              department: 'Engineering',
              discipline: 'Software Engineering',
              employmentType: 'Internship',
              workArrangement: 'Remote',
              location: 'Remote (Global)',
              seniority: 'Entry',
              description:
                'Join our product engineering team for a structured 12-week internship focused on data structures, clean coding practices, and real feature delivery.',
              responsibilities:
                'Collaborate with senior mentors; build tested API and UI features; participate in code reviews and design critiques.',
              requiredSkills: ['Data Structures', 'Algorithms', 'One Programming Language', 'Git'],
              preferredSkills: ['SQL', 'Web Development'],
              experienceRange: '0–1 years (Students Welcome)',
              salaryRange: 'Paid internship stipend (Illustrative Demo)',
              benefits: 'Mentorship, return-offer review, flexible academic scheduling.',
              status: 'active',
              isPublic: true,
              isDemo: true,
              applicationDeadline: deadline,
              assessmentTemplateId: graduateTemplate?.id ?? null,
              practicalChallengeId: sweChallengeId,
              minEducation: 'First-year through final-year students welcome',
              eligibilityNotes: 'First-year students are NOT excluded. Selection emphasizes reasoning and learning potential.',
              createdBy: ownerUser.id,
            },
            {
              workspaceId: wsRow.id,
              title: 'Electrical Systems Design Engineer',
              department: 'Hardware Infrastructure',
              discipline: 'Electrical Engineering',
              employmentType: 'Full-time',
              workArrangement: 'Onsite',
              location: 'Pune, India',
              seniority: 'Mid-level',
              description:
                'Support industrial power distribution design, protection coordination, and feeder sizing for next-generation lab facilities.',
              responsibilities:
                'Perform load calculations; select switchgear and protection devices; review single-line diagrams and safety compliance.',
              requiredSkills: ['Circuit Analysis', 'Power Systems', 'Protection Coordination'],
              preferredSkills: ['Power Electronics', 'Control Systems'],
              experienceRange: '2+ years',
              salaryRange: 'Competitive (Illustrative Demo)',
              benefits: 'Lab access, comprehensive insurance, engineering certification support.',
              status: 'active',
              isPublic: true,
              isDemo: true,
              applicationDeadline: deadline,
              assessmentTemplateId: eeTemplate?.id ?? null,
              practicalChallengeId: challengeByDiscipline.get('Electrical Engineering') ?? null,
              minEducation: 'B.E./B.Tech in Electrical Engineering',
              eligibilityNotes: 'Structured engineering submission used for practical review.',
              createdBy: ownerUser.id,
            },
          ]);
        }
      }
    }

    // Seed 5 clearly labeled synthetic applicant profiles for recruiter visibility demos
    const existingDemoApp = await db
      .select({ id: applicantProfiles.id })
      .from(applicantProfiles)
      .where(eq(applicantProfiles.isDemo, true))
      .limit(1);

    if (existingDemoApp.length === 0) {
      const synth = [
        { uid: 'demo-app-aarav', name: 'Aarav Mehta (Demo)', email: 'aarav.mehta@example.invalid', discipline: 'Software Engineering', college: 'State Institute of Technology', year: 'Final Year' },
        { uid: 'demo-app-maya', name: 'Maya Patel (Demo)', email: 'maya.patel@example.invalid', discipline: 'Software Engineering', college: 'National Engineering College', year: 'Graduate' },
        { uid: 'demo-app-noah', name: 'Noah Brooks (Demo)', email: 'noah.brooks@example.invalid', discipline: 'Computer Science and Information Technology', college: 'Regional University of Science', year: 'Third Year' },
        { uid: 'demo-app-sara', name: 'Sara Khan (Demo)', email: 'sara.khan@example.invalid', discipline: 'Electrical Engineering', college: 'Metro Polytechnic University', year: 'Final Year' },
        { uid: 'demo-app-liam', name: 'Liam Chen (Demo)', email: 'liam.chen@example.invalid', discipline: 'Software Engineering', college: 'Coastal Technical Institute', year: 'First Year' },
      ];
      for (const s of synth) {
        const [u] = await db
          .insert(users)
          .values({
            uid: s.uid,
            email: s.email,
            fullName: s.name,
            emailVerified: true,
            phoneVerified: true,
            primaryRole: 'APPLICANT',
            authProvider: 'demo_seed',
          })
          .onConflictDoNothing()
          .returning();
        if (u) {
          await db
            .insert(applicantProfiles)
            .values({
              userId: u.id,
              fullName: s.name,
              email: s.email,
              discipline: s.discipline,
              college: s.college,
              currentAcademicYear: s.year,
              educationLevel: 'Undergraduate',
              headline: `${s.discipline} candidate (${s.year})`,
              summary: 'Synthetic demonstration applicant profile showcasing multi-year undergraduate inclusivity.',
              isDemo: true,
            })
            .onConflictDoNothing();
        }
      }
    }

    seededOnce = true;
  } catch (err) {
    console.error('Ecosystem seed error:', err instanceof Error ? err.message : err);
  }
}
