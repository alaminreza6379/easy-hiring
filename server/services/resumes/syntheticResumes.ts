export interface SyntheticResumeSpec {
  id: string;
  filename: string;
  profileLabel: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  summary: string;
  skills: string[];
  experience: {
    title: string;
    company: string;
    dates: string;
    bullets: string[];
  }[];
  education: string[];
  projects?: string[];
  certifications?: string[];
}

export const SYNTHETIC_BACKEND_RESUMES: SyntheticResumeSpec[] = [
  {
    id: 'syn-1',
    filename: 'maya_patel_senior_backend_engineer.pdf',
    profileLabel: 'Strong match',
    name: 'Maya Patel',
    email: 'maya.patel@example.invalid',
    phone: '+1 555-0141',
    location: 'Austin, TX',
    summary:
      'Senior Backend Engineer with 7 years of experience designing distributed APIs, PostgreSQL data systems, and cloud-native microservices using Node.js, TypeScript, and Go.',
    skills: [
      'TypeScript',
      'Node.js',
      'Go',
      'PostgreSQL',
      'Redis',
      'Docker',
      'Kubernetes',
      'AWS (ECS, RDS, SQS)',
      'REST & GraphQL APIs',
      'Automated Testing',
      'Observability (OpenTelemetry, Prometheus)',
    ],
    experience: [
      {
        title: 'Senior Backend Engineer',
        company: 'Northwind Ledger Systems',
        dates: '2022 - Present',
        bullets: [
          'Architected high-throughput payment reconciliation APIs in Node.js and TypeScript handling 18,000 requests per minute with 99.98% uptime.',
          'Optimized PostgreSQL queries, indexing strategies, and partitioning across 120 GB transactional tables, lowering p95 latency from 410ms to 72ms.',
          'Led migration of 6 legacy services onto Docker and Kubernetes on AWS ECS with automated CI/CD checks and OpenTelemetry tracing.',
          'Mentored four mid-level engineers on API schema design, idempotency, and database migration safety.',
        ],
      },
      {
        title: 'Backend Software Engineer',
        company: 'Harbor Logistics Tech',
        dates: '2019 - 2022',
        bullets: [
          'Built asynchronous event pipelines using Redis queues and AWS SQS to process shipment webhooks reliably with dead-letter retry handling.',
          'Designed role-based access control and JWT session verification across multi-tenant REST APIs.',
        ],
      },
    ],
    education: ['B.S. in Computer Science, University of Texas at Austin (2018)'],
    certifications: ['AWS Certified Solutions Architect - Associate'],
  },
  {
    id: 'syn-2',
    filename: 'david_kim_backend_developer.pdf',
    profileLabel: 'Partial match',
    name: 'David Kim',
    email: 'david.kim@example.invalid',
    phone: '+1 555-0182',
    location: 'Seattle, WA',
    summary:
      'Backend Developer with 4 years of experience building RESTful services in Node.js and Express backed by PostgreSQL and MongoDB.',
    skills: ['JavaScript', 'TypeScript', 'Node.js', 'Express', 'PostgreSQL', 'MongoDB', 'Docker', 'Git', 'Jest'],
    experience: [
      {
        title: 'Software Engineer (Backend)',
        company: 'Pinecone Retail Tools',
        dates: '2022 - Present',
        bullets: [
          'Developed inventory sync REST APIs using Node.js, Express, and TypeScript serving 40+ SMB merchant storefronts.',
          'Maintained PostgreSQL schemas and wrote Drizzle/SQL migrations for product catalogs and order records.',
          'Wrote integration tests with Jest and Supertest, raising endpoint coverage from 48% to 81%.',
        ],
      },
      {
        title: 'Junior Web Developer',
        company: 'Cascade Digital Studio',
        dates: '2021 - 2022',
        bullets: [
          'Implemented client CMS backends in Express and MongoDB deployed on single-instance Linux VPS servers.',
        ],
      },
    ],
    education: ['B.S. in Informatics, University of Washington (2021)'],
    projects: ['Open-source rate limiter middleware for Express backed by in-memory sliding windows.'],
  },
  {
    id: 'syn-3',
    filename: 'elena_rostova_platform_engineer.pdf',
    profileLabel: 'Transferable experience',
    name: 'Elena Rostova',
    email: 'elena.rostova@example.invalid',
    phone: '+44 20 7946 0199',
    location: 'London, UK',
    summary:
      'Systems and Data Platform Engineer with 6 years of Python, FastAPI, PostgreSQL, and Kubernetes experience building reliable ingestion pipelines and internal developer tooling.',
    skills: ['Python', 'FastAPI', 'PostgreSQL', 'Kafka', 'Redis', 'Docker', 'Kubernetes', 'Terraform', 'AWS', 'CI/CD'],
    experience: [
      {
        title: 'Senior Data Platform Engineer',
        company: 'Meridian Analytics Group',
        dates: '2021 - Present',
        bullets: [
          'Built Python and FastAPI microservices consuming Kafka streams and persisting aggregated metrics in PostgreSQL.',
          'Managed production Kubernetes clusters using Terraform and GitHub Actions with Prometheus alerting and SLO dashboards.',
          'Reduced cloud compute spend by 28% by right-sizing worker pods and tuning connection pooling via PgBouncer.',
        ],
      },
      {
        title: 'Software Engineer',
        company: 'Clearwater Health Data',
        dates: '2019 - 2021',
        bullets: [
          'Implemented secure ETL pipelines with audit logging and automated schema validation for clinical datasets.',
        ],
      },
    ],
    education: ['M.Sc. in Distributed Systems, University of Edinburgh (2019)'],
  },
  {
    id: 'syn-4',
    filename: 'carlos_mendez_fullstack_dev.pdf',
    profileLabel: 'Missing key evidence',
    name: 'Carlos Mendez',
    email: 'carlos.mendez@example.invalid',
    phone: '+1 555-0134',
    location: 'Denver, CO',
    summary:
      'Frontend-leaning Full-Stack Developer focused on React interfaces, design systems, and lightweight serverless API routes.',
    skills: ['React', 'Next.js', 'TypeScript', 'Tailwind CSS', 'HTML/CSS', 'Firebase', 'GraphQL (client)', 'Node.js basics'],
    experience: [
      {
        title: 'Full-Stack Developer',
        company: 'Sunburst Creative Agency',
        dates: '2022 - Present',
        bullets: [
          'Delivered responsive marketing websites and interactive customer portals using React, Next.js, and Tailwind CSS.',
          'Connected frontend dashboards to Firebase Firestore and simple Node.js webhook handlers.',
          'Improved Lighthouse performance scores from 61 to 94 through image optimization and code splitting.',
        ],
      },
    ],
    education: ['B.A. in Graphic & Interactive Design, Colorado State University (2021)'],
  },
  {
    id: 'syn-5',
    filename: 'sam_jordan_brief_cv.pdf',
    profileLabel: 'Insufficient evidence',
    name: 'Sam Jordan',
    email: 'sam.jordan@example.invalid',
    phone: '+1 555-0177',
    location: 'Chicago, IL',
    summary: 'Software engineer open to backend engineering roles.',
    skills: ['Java', 'SQL', 'APIs', 'Cloud'],
    experience: [
      {
        title: 'Software Developer',
        company: 'Confidential Consulting Client',
        dates: '2023 - Present',
        bullets: ['Worked on backend services and database updates for internal enterprise applications.'],
      },
      {
        title: 'IT Analyst',
        company: 'Midwest Logistics Co.',
        dates: '2021 - 2023',
        bullets: ['Supported internal tools and created ad-hoc SQL reports.'],
      },
    ],
    education: ['B.S. in Information Systems (2021)'],
  },
];

export const SYNTHETIC_BACKEND_JOB = {
  title: 'Senior Backend Engineer',
  department: 'Engineering',
  employmentType: 'Full-time',
  workArrangement: 'Hybrid',
  location: 'Austin, TX / Remote',
  seniority: 'Senior',
  experienceRange: '5+ years',
  salaryRange: '',
  benefits: '',
  description: `We are looking for a Senior Backend Engineer to design, build, and scale the core APIs and data systems powering our multi-tenant SaaS platform. You will partner closely with product and infrastructure engineers to ship reliable, secure, and well-tested backend services.

Required qualifications:
- 5+ years of production backend engineering experience using Node.js and TypeScript (Go is a plus).
- Deep hands-on expertise with PostgreSQL, including schema design, indexing, query optimization, and safe migrations.
- Experience building scalable RESTful or GraphQL APIs with authentication, RBAC, and asynchronous queues (Redis, SQS, or Kafka).
- Proficiency with Docker, Kubernetes, and cloud deployment workflows (AWS or GCP).
- Strong commitment to automated testing, observability, and structured incident debugging.`,
  responsibilities: `- Design and maintain high-availability backend APIs and background job pipelines.
- Optimize PostgreSQL database schemas and query performance as tenant volume grows.
- Mentor engineers on API contracts, security boundaries, and testing standards.
- Instrument services with tracing, metrics, and actionable alerting.`,
  requiredSkills: ['Node.js', 'TypeScript', 'PostgreSQL', 'REST APIs', 'Docker', 'Kubernetes', 'Automated Testing'],
  preferredSkills: ['Go', 'Redis', 'AWS', 'OpenTelemetry', 'Kafka'],
};

export async function generateSyntheticResumePdf(spec: SyntheticResumeSpec): Promise<Buffer> {
  const { default: PDFDocument } = await import('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 54 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fontSize(20).font('Helvetica-Bold').fillColor('#101828').text(spec.name);
    doc.moveDown(0.2);
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#667085')
      .text(`${spec.location}  |  ${spec.email}  |  ${spec.phone}`);
    doc.moveDown(0.4);
    doc.fontSize(8).fillColor('#667085').text('SYNTHETIC SAMPLE RESUME — GENERATED FOR DEMONSTRATION ONLY');
    doc.moveDown(0.6);
    doc.moveTo(54, doc.y).lineTo(558, doc.y).strokeColor('#CBD5E1').lineWidth(0.75).stroke();
    doc.moveDown(0.7);

    // Summary
    doc.fontSize(11).font('Helvetica-Bold').fillColor('#16233A').text('PROFESSIONAL SUMMARY');
    doc.moveDown(0.25);
    doc.fontSize(10).font('Helvetica').fillColor('#172033').text(spec.summary, { lineGap: 2 });
    doc.moveDown(0.7);

    // Skills
    doc.fontSize(11).font('Helvetica-Bold').fillColor('#16233A').text('SKILLS');
    doc.moveDown(0.25);
    doc.fontSize(10).font('Helvetica').fillColor('#172033').text(spec.skills.join('  •  '), { lineGap: 2 });
    doc.moveDown(0.7);

    // Experience
    doc.fontSize(11).font('Helvetica-Bold').fillColor('#16233A').text('WORK EXPERIENCE');
    doc.moveDown(0.3);
    for (const exp of spec.experience) {
      doc.fontSize(10.5).font('Helvetica-Bold').fillColor('#101828').text(`${exp.title} — ${exp.company}`);
      doc.fontSize(9.5).font('Helvetica-Oblique').fillColor('#667085').text(exp.dates);
      doc.moveDown(0.15);
      for (const bullet of exp.bullets) {
        doc.fontSize(9.8).font('Helvetica').fillColor('#172033').text(`•  ${bullet}`, {
          indent: 10,
          lineGap: 1.5,
        });
      }
      doc.moveDown(0.45);
    }

    // Projects
    if (spec.projects?.length) {
      doc.fontSize(11).font('Helvetica-Bold').fillColor('#16233A').text('PROJECTS');
      doc.moveDown(0.25);
      for (const proj of spec.projects) {
        doc.fontSize(9.8).font('Helvetica').fillColor('#172033').text(`•  ${proj}`, { indent: 10, lineGap: 1.5 });
      }
      doc.moveDown(0.5);
    }

    // Education
    doc.fontSize(11).font('Helvetica-Bold').fillColor('#16233A').text('EDUCATION');
    doc.moveDown(0.25);
    for (const edu of spec.education) {
      doc.fontSize(10).font('Helvetica').fillColor('#172033').text(edu);
    }
    doc.moveDown(0.5);

    // Certifications
    if (spec.certifications?.length) {
      doc.fontSize(11).font('Helvetica-Bold').fillColor('#16233A').text('CERTIFICATIONS');
      doc.moveDown(0.25);
      for (const cert of spec.certifications) {
        doc.fontSize(10).font('Helvetica').fillColor('#172033').text(cert);
      }
    }

    doc.end();
  });
}
