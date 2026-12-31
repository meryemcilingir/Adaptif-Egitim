import { Semester, termName } from '../../../../features/adaptive-learning/domain/academic-term.rules';
import { Role } from '../../../auth/permission.model';
import { Cohort, Term } from '../../../../features/adaptive-learning/models/common.model';
import { Program } from '../../../../features/adaptive-learning/models/program.model';
import { MockUser } from '../db/db-schema';
import { programCatalog } from './course-catalog';
import {
  FIRST_NAMES_EN,
  FIRST_NAMES_TR,
  LAST_NAMES_EN,
  LAST_NAMES_TR,
  SeedContext,
  slugify,
} from './seed-context';
import { SeedLang } from './seed-lang';

export interface OrganizationSeed {
  readonly programs: Program[];
  readonly terms: Term[];
  readonly cohorts: Cohort[];
  readonly users: MockUser[];
  readonly studentIds: readonly string[];
  readonly instructorIds: readonly string[];
}

const DEMO_PASSWORD = 'demo1234';

const INSTRUCTOR_COUNT = 20;
/** 11 normal grup (9 kişi) + 1 küçük grup (3 kişi) = 102 öğrenci. */
const REGULAR_COHORT_COUNT = 11;
const REGULAR_COHORT_SIZE = 9;
const SMALL_COHORT_SIZE = 3;

/**
 * AI_CONTEXT.md §9'daki demo hesaplarla birebir aynı.
 * E-posta adresleri iki dilde de aynıdır: demo girişleri dil seçiminden etkilenmez.
 */
interface DemoAccount {
  readonly email: string;
  readonly fullName: Readonly<Record<SeedLang, string>>;
  readonly title: Readonly<Record<SeedLang, string>>;
  readonly roles: readonly Role[];
}

const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    email: 'student@adaptif.dev',
    fullName: { tr: 'Elif Yılmaz', en: 'Emma Wilson' },
    title: { tr: 'Öğrenci · 3. Sınıf', en: 'Student · Year 3' },
    roles: ['STUDENT'],
  },
  {
    email: 'instructor@adaptif.dev',
    fullName: { tr: 'Dr. Kaan Demir', en: 'Dr. Daniel Reed' },
    title: { tr: 'Öğretim Görevlisi', en: 'Lecturer' },
    roles: ['INSTRUCTOR'],
  },
  {
    email: 'specialist@adaptif.dev',
    fullName: { tr: 'Selin Aydın', en: 'Sarah Mitchell' },
    title: { tr: 'Ölçme ve Değerlendirme Uzmanı', en: 'Assessment Specialist' },
    roles: ['ASSESSMENT_SPECIALIST'],
  },
  {
    email: 'manager@adaptif.dev',
    fullName: { tr: 'Emre Şahin', en: 'James Turner' },
    title: { tr: 'Program Koordinatörü', en: 'Program Coordinator' },
    roles: ['PROGRAM_MANAGER'],
  },
  {
    email: 'observer@adaptif.dev',
    fullName: { tr: 'Ayşe Kaya', en: 'Laura Bennett' },
    title: { tr: 'Kalite Gözlemcisi', en: 'Quality Observer' },
    roles: ['OBSERVER'],
  },
  {
    email: 'admin@adaptif.dev',
    fullName: { tr: 'Mert Çelik', en: 'Michael Brooks' },
    title: { tr: 'Platform Yöneticisi', en: 'Platform Administrator' },
    roles: ['PLATFORM_ADMIN'],
  },
];

/** Dile göre ünvanlar ve e-posta ekleri. Diziler iki dilde aynı uzunluktadır (rastgele seçim aynı kalsın). */
const TEXT = {
  tr: {
    instructorTitles: ['Öğretim Görevlisi', 'Doç. Dr.', 'Prof. Dr.', 'Araştırma Görevlisi'],
    specialistTitle: 'Ölçme ve Değerlendirme Uzmanı',
    observerTitle: 'Kalite Gözlemcisi',
    studentTitle: (year: number) => `Öğrenci · ${year}. Sınıf`,
    specialistEmail: 'olcme',
    observerEmail: 'gozlem',
    sampleEmail: 'ornek',
    studentDomain: 'ogrenci.adaptif.dev',
    programDescription: (name: string) =>
      `${name} kapsamındaki dersler, kazanımlar ve ölçme süreçlerini kapsayan akademik program.`,
    cohortName: (suffix: string) => `2026-${suffix} Grubu`,
    smallCohortName: 'Yaz Okulu (Küçük Grup)',
  },
  en: {
    instructorTitles: ['Lecturer', 'Associate Professor', 'Professor', 'Research Assistant'],
    specialistTitle: 'Assessment Specialist',
    observerTitle: 'Quality Observer',
    studentTitle: (year: number) => `Student · Year ${year}`,
    specialistEmail: 'assessment',
    observerEmail: 'observer',
    sampleEmail: 'sample',
    studentDomain: 'students.adaptif.dev',
    programDescription: (name: string) =>
      `Academic program covering the courses, learning outcomes and assessment of ${name}.`,
    cohortName: (suffix: string) => `Group 2026-${suffix}`,
    smallCohortName: 'Summer School (Small Group)',
  },
} as const;

/** Birim adları birincil role göre (ünvan metnine bakılmaz: ünvan dile göre değişir). */
const DEPARTMENTS: Readonly<Record<SeedLang, Readonly<Record<Role | 'DEFAULT', string>>>> = {
  tr: {
    STUDENT: 'Öğrenci İşleri',
    ASSESSMENT_SPECIALIST: 'Ölçme ve Değerlendirme',
    PROGRAM_MANAGER: 'Akademik Koordinasyon',
    PLATFORM_ADMIN: 'Akademik Koordinasyon',
    OBSERVER: 'Kalite Güvence',
    INSTRUCTOR: 'Mühendislik Fakültesi',
    DEFAULT: 'Mühendislik Fakültesi',
  },
  en: {
    STUDENT: 'Student Affairs',
    ASSESSMENT_SPECIALIST: 'Measurement and Evaluation',
    PROGRAM_MANAGER: 'Academic Coordination',
    PLATFORM_ADMIN: 'Academic Coordination',
    OBSERVER: 'Quality Assurance',
    INSTRUCTOR: 'Faculty of Engineering',
    DEFAULT: 'Faculty of Engineering',
  },
};

const COHORT_SUFFIXES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];

/**
 * Kurum yapısı: programlar, dönemler, cohort'lar ve kullanıcılar.
 *
 * Son cohort bilinçli olarak KÜÇÜK tutulur (3 öğrenci) — gizlilik eşiği (BR-17)
 * demo sırasında gerçekten tetiklensin diye.
 */
export function seedOrganization(ctx: SeedContext): OrganizationSeed {
  const text = TEXT[ctx.lang];
  const firstNames = ctx.text(FIRST_NAMES_TR, FIRST_NAMES_EN);
  const lastNames = ctx.text(LAST_NAMES_TR, LAST_NAMES_EN);
  const catalog = programCatalog(ctx.lang);

  /*
   * Programların çoğu yayında; son ikisi bilinçli olarak inceleme/taslak bırakılır
   * ki yayın iş akışı (BR-21) ve durum filtreleri demo edilebilsin.
   */
  const programs: Program[] = catalog.map((blueprint, index) => {
    const state =
      index === catalog.length - 1
        ? 'DRAFT'
        : index === catalog.length - 2
          ? 'REVIEW'
          : 'PUBLISHED';

    return {
      id: `prg_${String(index + 1).padStart(3, '0')}`,
      code: blueprint.code,
      name: blueprint.name,
      description: text.programDescription(blueprint.name),
      state,
      coordinatorId: '',
      coordinatorName: '',
      courseCount: 0,
      outcomeCount: 0,
      studentCount: 0,
      publishedAt: state === 'PUBLISHED' ? ctx.date(-220 + index) : null,
      archivedAt: null,
      createdAt: ctx.date(-320 + index),
      updatedAt: ctx.pastDate(1, 40),
      version: 1,
      createdBy: '',
      updatedBy: '',
    } satisfies Program;
  });

  const terms: Term[] = [
    term('trm_001', '2025-2026', 'FALL', ctx.date(-280), ctx.date(-160), ctx),
    term('trm_002', '2025-2026', 'SPRING', ctx.date(-150), ctx.date(30), ctx),
    term('trm_003', '2026-2027', 'FALL', ctx.date(75), ctx.date(200), ctx),
  ];

  const users: MockUser[] = [];
  const studentIds: string[] = [];
  const instructorIds: string[] = [];

  const createUser = (input: {
    fullName: string;
    email: string;
    roles: readonly Role[];
    title: string;
    programId: string | null;
    /** Yalnızca yaşam döngüsü örneklerinde verilir; diğer herkes aktiftir. */
    lifecycle?: Pick<MockUser, 'state' | 'lastLoginAt' | 'failedLoginCount' | 'archivedAt'>;
  }): MockUser => {
    const id = ctx.id('usr');
    const user: MockUser = {
      id,
      fullName: input.fullName,
      email: input.email,
      username: usernameOf(input.email),
      department: DEPARTMENTS[ctx.lang][input.roles[0] ?? 'DEFAULT'] ?? DEPARTMENTS[ctx.lang].DEFAULT,
      password: DEMO_PASSWORD,
      avatarUrl: null,
      roles: input.roles,
      primaryRole: input.roles[0]!,
      title: input.title,
      programId: input.programId,
      courseIds: [],
      cohortIds: [],
      ...(input.lifecycle ?? {
        state: 'ACTIVE',
        lastLoginAt: ctx.pastDate(0, 6),
        failedLoginCount: 0,
        archivedAt: null,
      }),
      /*
       * Kayıt tarihleri YILA YAYILIR.
       *
       * Hepsi aynı güne yazılınca yönetim panosundaki "kullanıcı büyümesi"
       * grafiği son 30 günde düz bir çizgi oluyordu: gerçek bir platformda
       * hesaplar zamana yayılarak açılır.
       */
      createdAt: ctx.date(-ctx.rng.int(5, 330)),
      updatedAt: ctx.pastDate(0, 30),
      version: 1,
    };
    users.push(user);
    return user;
  };

  // 1) Demo hesapları — her rol için bir tane.
  for (const account of DEMO_ACCOUNTS) {
    const user = createUser({
      fullName: account.fullName[ctx.lang],
      email: account.email,
      roles: account.roles,
      title: account.title[ctx.lang],
      programId: programs[0]!.id,
    });

    if (account.roles.includes('STUDENT')) studentIds.push(user.id);
    if (account.roles.includes('INSTRUCTOR')) instructorIds.push(user.id);
  }

  // 2) Ek eğitmenler — 20 eğitmene tamamlanır, programlara dağıtılır.
  for (let i = instructorIds.length; i < INSTRUCTOR_COUNT; i++) {
    const fullName = `${firstNames[(i * 7) % firstNames.length]} ${lastNames[(i * 3) % lastNames.length]}`;
    const user = createUser({
      fullName: `Dr. ${fullName}`,
      email: `${slugify(fullName)}.${i}@adaptif.dev`,
      roles: ['INSTRUCTOR'],
      title: ctx.rng.pick(text.instructorTitles),
      programId: programs[i % programs.length]!.id,
    });
    instructorIds.push(user.id);
  }

  // 3) Ölçme uzmanı ve gözlemci kadrosu — analitik ekranlarının kapsam testi için.
  for (let i = 0; i < 3; i++) {
    const fullName = `${firstNames[(i * 11 + 5) % firstNames.length]} ${lastNames[(i * 5 + 2) % lastNames.length]}`;
    createUser({
      fullName,
      email: `${slugify(fullName)}.${text.specialistEmail}${i}@adaptif.dev`,
      roles: ['ASSESSMENT_SPECIALIST'],
      title: text.specialistTitle,
      programId: programs[i % programs.length]!.id,
    });
  }

  for (let i = 0; i < 2; i++) {
    const fullName = `${firstNames[(i * 13 + 9) % firstNames.length]} ${lastNames[(i * 7 + 4) % lastNames.length]}`;
    createUser({
      fullName,
      email: `${slugify(fullName)}.${text.observerEmail}${i}@adaptif.dev`,
      roles: ['OBSERVER'],
      title: text.observerTitle,
      programId: programs[i % programs.length]!.id,
    });
  }

  // 4) Öğrenciler.
  const studentTarget = REGULAR_COHORT_COUNT * REGULAR_COHORT_SIZE + SMALL_COHORT_SIZE;
  for (let i = studentIds.length; i < studentTarget; i++) {
    const fullName = `${firstNames[i % firstNames.length]} ${lastNames[(i * 3 + 1) % lastNames.length]}`;
    const user = createUser({
      fullName,
      email: `${slugify(fullName)}${i}@${text.studentDomain}`,
      roles: ['STUDENT'],
      title: text.studentTitle((i % 4) + 1),
      programId: programs[i % programs.length]!.id,
    });
    studentIds.push(user.id);
  }

  /*
   * 4b) Yaşam döngüsü örnekleri.
   *
   * Bu hesaplar hiçbir cohort'a katılmaz ve etkinlik üretmez; yönetim
   * ekranlarındaki durum filtresi, askıya alma ve kilit açma akışları
   * denenebilsin diye vardır.
   */
  for (const sample of LIFECYCLE_SAMPLES) {
    const fullName = sample.fullName[ctx.lang];
    createUser({
      fullName,
      email: `${slugify(fullName)}.${text.sampleEmail}@adaptif.dev`,
      roles: [sample.role],
      title: sample.title[ctx.lang],
      programId: programs[0]!.id,
      lifecycle: {
        state: sample.state,
        lastLoginAt: sample.everLoggedIn ? ctx.pastDate(20, 120) : null,
        failedLoginCount: sample.failedLoginCount,
        archivedAt: sample.archived ? ctx.date(-25) : null,
      },
    });
  }

  // 5) Cohort dağılımı — son grup gizlilik eşiğinin altında kalır.
  const cohorts: Cohort[] = [];
  for (let index = 0; index < REGULAR_COHORT_COUNT; index++) {
    cohorts.push({
      id: `chr_${String(index + 1).padStart(3, '0')}`,
      name: text.cohortName(COHORT_SUFFIXES[index]!),
      programId: programs[index % programs.length]!.id,
      termId: terms[1]!.id,
      studentIds: studentIds.slice(index * REGULAR_COHORT_SIZE, (index + 1) * REGULAR_COHORT_SIZE),
    });
  }

  cohorts.push({
    id: `chr_${String(REGULAR_COHORT_COUNT + 1).padStart(3, '0')}`,
    name: text.smallCohortName,
    programId: programs[0]!.id,
    termId: terms[1]!.id,
    studentIds: studentIds.slice(-SMALL_COHORT_SIZE),
  });

  // 6) Cohort üyeliğini kullanıcı kaydına geri yaz (veri kapsamı kontrolü için).
  const withCohorts = users.map((user) => {
    const memberOf = cohorts.filter((cohort) => cohort.studentIds.includes(user.id));
    if (memberOf.length > 0) {
      return { ...user, cohortIds: memberOf.map((cohort) => cohort.id) };
    }
    // Gözlemci yalnızca yetkilendirildiği cohort'ları izleyebilir.
    if (user.roles.includes('OBSERVER')) {
      return { ...user, cohortIds: cohorts.slice(0, 3).map((cohort) => cohort.id) };
    }
    return user;
  });

  // 7) Program koordinatörü: program yöneticisi rolündeki kullanıcı atanır.
  const coordinator =
    withCohorts.find((user) => user.roles.includes('PROGRAM_MANAGER')) ?? withCohorts[0]!;

  const programsWithCoordinator = programs.map((program) => ({
    ...program,
    coordinatorId: coordinator.id,
    coordinatorName: coordinator.fullName,
    createdBy: coordinator.id,
    updatedBy: coordinator.id,
  }));

  return {
    programs: programsWithCoordinator,
    terms,
    cohorts,
    users: withCohorts,
    studentIds,
    instructorIds,
  };
}


/**
 * Giriş adı e-postanın yerel kısmından türetilir.
 *
 * Ayrı bir alan olarak SAKLANIR (türetilmiş bırakılmaz): e-posta adresi
 * değiştiğinde kullanıcının giriş adı kendiliğinden değişmemelidir.
 */
function usernameOf(email: string): string {
  return (email.split('@')[0] ?? email).toLocaleLowerCase('tr-TR');
}

/** İngilizce dönem adları (Türkçe ad `termName()` ile üretilir). */
const SEMESTER_EN: Readonly<Record<Semester, string>> = {
  FALL: 'Fall',
  SPRING: 'Spring',
  SUMMER: 'Summer',
};

/** Dönem kaydı — ad `termName()` ile üretilir, elle yazılmaz. */
function term(
  id: string,
  academicYear: string,
  semester: Semester,
  startDate: string,
  endDate: string,
  ctx: SeedContext,
): Term {
  return {
    id,
    name: ctx.lang === 'en' ? `${academicYear} ${SEMESTER_EN[semester]}` : termName({ academicYear, semester }),
    academicYear,
    semester,
    startDate,
    endDate,
    archivedAt: null,
    createdAt: ctx.date(-320),
    updatedAt: ctx.date(-320),
    version: 1,
  };
}


/**
 * Yaşam döngüsü örnekleri.
 *
 * Askıya alınmış, arşivlenmiş, davet edilmiş ve kilitli hesaplar AYRI olarak
 * üretilir ve hiçbir cohort'a katılmaz. Var olan öğrencilere rastgele durum
 * atamak, "hiç giriş yapmamış" görünen bir hesabın 10 sınav denemesi olmasına
 * yol açıyordu: veri kendi içinde çelişirdi.
 */
const LIFECYCLE_SAMPLES: readonly {
  fullName: Readonly<Record<SeedLang, string>>;
  title: Readonly<Record<SeedLang, string>>;
  role: Role;
  state: MockUser['state'];
  failedLoginCount: number;
  everLoggedIn: boolean;
  archived: boolean;
}[] = [
  {
    fullName: { tr: 'Yusuf Ergin', en: 'Peter Lawson' },
    title: { tr: 'Öğretim Görevlisi', en: 'Lecturer' },
    role: 'INSTRUCTOR',
    state: 'INVITED',
    failedLoginCount: 0,
    everLoggedIn: false,
    archived: false,
  },
  {
    fullName: { tr: 'Nazlı Erdoğan', en: 'Megan Foster' },
    title: { tr: 'Öğrenci · 1. Sınıf', en: 'Student · Year 1' },
    role: 'STUDENT',
    state: 'INVITED',
    failedLoginCount: 0,
    everLoggedIn: false,
    archived: false,
  },
  {
    fullName: { tr: 'Kerem Balcı', en: 'Kevin Hughes' },
    title: { tr: 'Araştırma Görevlisi', en: 'Research Assistant' },
    role: 'INSTRUCTOR',
    state: 'ACTIVE',
    failedLoginCount: 5,
    everLoggedIn: true,
    archived: false,
  },
  {
    fullName: { tr: 'Melis Yalçın', en: 'Rachel Price' },
    title: { tr: 'Kalite Gözlemcisi', en: 'Quality Observer' },
    role: 'OBSERVER',
    state: 'SUSPENDED',
    failedLoginCount: 0,
    everLoggedIn: true,
    archived: false,
  },
  {
    fullName: { tr: 'Onur Şahin', en: 'Ryan Douglas' },
    title: { tr: 'Öğretim Görevlisi', en: 'Lecturer' },
    role: 'INSTRUCTOR',
    state: 'ARCHIVED',
    failedLoginCount: 0,
    everLoggedIn: true,
    archived: true,
  },
];
