import { Role } from '../../../auth/permission.model';
import { RoleDefinition, systemRoleSeeds } from '../../../auth/role-definition';
import {
  CampaignKind,
  LoginEvent,
  NotificationCampaign,
} from '../../../../features/administration/models/admin.model';
import { NotificationAudience } from '../../../../features/adaptive-learning/domain/notification-targeting';
import { MockUser, StoredSettings } from '../db/db-schema';
import { SeedContext } from './seed-context';
import { SeedLang } from './seed-lang';
import { mockIpAddress } from '../handlers/audit-writer';

/**
 * Yönetim tohum verisi (Sprint 9).
 *
 * Roller derleme zamanı matristen türetilir (`systemRoleSeeds`); burada elle
 * ikinci bir izin listesi YAZILMAZ. Yazılsaydı iki liste zamanla ayrışır ve
 * hangisinin doğru olduğu belirsizleşirdi.
 */

export interface AdministrationSeed {
  readonly roleDefinitions: RoleDefinition[];
  readonly systemSettings: StoredSettings[];
  readonly loginEvents: LoginEvent[];
  readonly notificationCampaigns: NotificationCampaign[];
}

export function seedAdministration(ctx: SeedContext, users: readonly MockUser[]): AdministrationSeed {
  return {
    roleDefinitions: buildRoles(ctx),
    systemSettings: [buildSettings(ctx, users)],
    loginEvents: buildLoginEvents(ctx, users),
    notificationCampaigns: buildCampaigns(ctx, users),
  };
}

function buildRoles(ctx: SeedContext): RoleDefinition[] {
  return systemRoleSeeds(ctx.date(-320)).map((seed, index) => ({
    ...seed,
    ...(ctx.lang === 'en' ? ROLE_TEXT_EN[seed.key as Role] : {}),
    id: `rol_${String(index + 1).padStart(3, '0')}`,
  }));
}

/** Sistem rollerinin İngilizce adı ve açıklaması (arayüzün `roles` / `roleDescriptions` çevirileriyle aynı). */
const ROLE_TEXT_EN: Readonly<Record<Role, { name: string; description: string }>> = {
  STUDENT: {
    name: 'Student',
    description: 'Uses assigned courses, the adaptive study plan and exam sessions.',
  },
  INSTRUCTOR: {
    name: 'Instructor',
    description: 'Manages content, questions, rubrics, grading and student progress.',
  },
  ASSESSMENT_SPECIALIST: {
    name: 'Assessment Specialist',
    description:
      'Reviews question quality, exam blueprints, difficulty and discrimination analyses.',
  },
  PROGRAM_MANAGER: {
    name: 'Program Manager',
    description: 'Manages the learning outcome map, programs, cohorts and publishing.',
  },
  OBSERVER: {
    name: 'Observer',
    description: 'Has read-only access to reports for the assigned cohort.',
  },
  PLATFORM_ADMIN: {
    name: 'Platform Administrator',
    description: 'Manages roles, permissions, terms and system parameters.',
  },
};

function buildSettings(ctx: SeedContext, users: readonly MockUser[]): StoredSettings {
  const admin = users.find((user) => user.roles.includes('PLATFORM_ADMIN'));

  return {
    id: 'settings',
    // Ürün adı dile göre: İngilizce arayüzde "Adaptif", Türkçede "Adaptif Eğitim".
    platformName: ctx.text('Adaptif Eğitim', 'Adaptif'),
    logoInitials: 'AE',
    timeZone: 'Europe/Istanbul',
    language: ctx.lang,

    examDurationMinutes: 60,
    autosaveSeconds: 15,
    regradeEnabled: true,

    emailEnabled: false,
    systemNotificationsEnabled: true,

    sessionTimeoutMinutes: 45,
    passwordMinLength: 8,
    passwordRequireNumber: true,
    passwordRequireUppercase: true,
    passwordRequireSymbol: false,
    loginAttempts: 5,

    dataRetentionMonths: 24,
    exportRowLimit: 5000,

    updatedAt: ctx.date(-30),
    updatedBy: admin?.id ?? '',
    version: 1,
  };
}

/**
 * Giriş geçmişi.
 *
 * Başarısız denemeler de üretilir: hepsi başarılı olsaydı denetim ekranındaki
 * "başarısız giriş" filtresi hiçbir zaman sonuç göstermez ve çalışıp
 * çalışmadığı anlaşılmazdı.
 */
function buildLoginEvents(ctx: SeedContext, users: readonly MockUser[]): LoginEvent[] {
  const agents = [
    'Chrome 141 · Windows 11',
    'Safari 18 · macOS',
    'Firefox 133 · Ubuntu',
    'Chrome 141 · Android',
  ];

  const events: LoginEvent[] = [];

  for (const user of users) {
    const count = ctx.rng.int(2, 8);

    for (let index = 0; index < count; index += 1) {
      const success = ctx.rng.int(1, 10) > 2;

      events.push({
        id: ctx.id('lgn'),
        userId: user.id,
        at: ctx.pastDate(0, 45),
        ipAddress: mockIpAddress(user.id),
        userAgent: agents[ctx.rng.int(0, agents.length - 1)] ?? agents[0]!,
        success,
      });
    }
  }

  return events.sort((a, b) => b.at.localeCompare(a.at));
}

interface CampaignSeed {
  readonly title: string;
  readonly body: string;
  readonly kind: CampaignKind;
  readonly audience: NotificationAudience;
  /** Rol hedefli bildirimde rol anahtarı; "herkes" için `null`. */
  readonly role: Role | null;
  readonly state: NotificationCampaign['state'];
}

interface CampaignText {
  readonly title: string;
  readonly body: string;
}

/** Kampanya iskeleti (dil bağımsız) — metinler `CAMPAIGN_TEXT` içinde, aynı sırada. */
const CAMPAIGNS: readonly Omit<CampaignSeed, 'title' | 'body'>[] = [
  { kind: 'announcement', audience: 'all', role: null, state: 'SENT' },
  { kind: 'warning', audience: 'all', role: null, state: 'SENT' },
  { kind: 'exam', audience: 'role', role: 'INSTRUCTOR', state: 'SENT' },
  { kind: 'system', audience: 'role', role: 'PROGRAM_MANAGER', state: 'DRAFT' },
  { kind: 'announcement', audience: 'all', role: null, state: 'SCHEDULED' },
];

const CAMPAIGN_TEXT: Readonly<Record<SeedLang, readonly CampaignText[]>> = {
  tr: [
    {
      title: 'Bahar dönemi sınav takvimi yayımlandı',
      body: 'Ara sınav tarihleri ders sayfalarınızda görünür durumda. Takvimi kontrol edip çakışma varsa bölüm sekreterliğine bildirin.',
    },
    {
      title: 'Planlı bakım: cumartesi 02:00-04:00',
      body: 'Bakım penceresinde sınav oturumu başlatılamayacaktır. Devam eden oturumlar etkilenmez; cevaplarınız kaydedilir.',
    },
    {
      title: 'Değerlendirme bekleyen açık uçlu cevaplar',
      body: 'Sınavlarınızda elle puanlanmayı bekleyen cevaplar var. Değerlendirme kuyruğundan ilerleyebilirsiniz.',
    },
    {
      title: 'Yeni öneri motoru raporu hazır',
      body: 'Öneri kabul oranları güncellendi. Analitik bölümünden inceleyebilirsiniz.',
    },
    {
      title: 'Dönem sonu değerlendirme anketi',
      body: 'Anket bağlantısı dönem bitiminde gönderilecektir. Katılım gönüllüdür.',
    },
  ],
  en: [
    {
      title: 'Spring exam schedule published',
      body: 'Midterm dates are now on your course pages. Check the schedule and report any clashes to the department office.',
    },
    {
      title: 'Planned maintenance: Saturday 02:00-04:00',
      body: 'Exam sessions cannot be started during the maintenance window. Sessions already running are not affected; your answers are saved.',
    },
    {
      title: 'Open-ended answers waiting for grading',
      body: 'Some answers in your exams are waiting to be graded by hand. You can continue from the grading queue.',
    },
    {
      title: 'New recommendation engine report ready',
      body: 'Recommendation acceptance rates were updated. You can review them in Analytics.',
    },
    {
      title: 'End-of-term feedback survey',
      body: 'The survey link will be sent at the end of the term. Taking part is optional.',
    },
  ],
};

/** Hedef kitle etiketi (kayıtta saklanır; arayüz kitle türünden çevirir). */
const AUDIENCE_LABELS: Readonly<Record<SeedLang, Readonly<Record<Role | 'ALL', string>>>> = {
  tr: {
    ALL: 'Tüm kullanıcılar',
    STUDENT: 'Öğrenci',
    INSTRUCTOR: 'Eğitmen',
    ASSESSMENT_SPECIALIST: 'Ölçme Uzmanı',
    PROGRAM_MANAGER: 'Program Yöneticisi',
    OBSERVER: 'Gözlemci',
    PLATFORM_ADMIN: 'Platform Yöneticisi',
  },
  en: {
    ALL: 'All users',
    STUDENT: 'Student',
    INSTRUCTOR: 'Instructor',
    ASSESSMENT_SPECIALIST: 'Assessment Specialist',
    PROGRAM_MANAGER: 'Program Manager',
    OBSERVER: 'Observer',
    PLATFORM_ADMIN: 'Platform Administrator',
  },
};

function campaignSeeds(lang: SeedLang): CampaignSeed[] {
  return CAMPAIGNS.map((campaign, index) => ({ ...campaign, ...CAMPAIGN_TEXT[lang][index]! }));
}

function buildCampaigns(ctx: SeedContext, users: readonly MockUser[]): NotificationCampaign[] {
  const admin = users.find((user) => user.roles.includes('PLATFORM_ADMIN'));
  const activeUsers = users.filter((user) => user.state !== 'ARCHIVED');

  const labels = AUDIENCE_LABELS[ctx.lang];

  return campaignSeeds(ctx.lang).map((seed, index) => {
    const createdAt = ctx.date(-(30 - index * 5), 10, 0);

    const recipientCount =
      seed.state === 'SENT' ? recipientEstimate(seed, activeUsers) : null;

    return {
      id: `ntc_${String(index + 1).padStart(3, '0')}`,
      title: seed.title,
      body: seed.body,
      kind: seed.kind,
      audience: seed.audience,
      audienceValue: seed.audience === 'role' ? seed.role : null,
      audienceLabel: labels[seed.role ?? 'ALL'],
      state: seed.state,
      recipientCount,
      scheduledFor: seed.state === 'SCHEDULED' ? ctx.date(20, 9, 0) : null,
      sentAt: seed.state === 'SENT' ? createdAt : null,
      createdBy: admin?.id ?? '',
      createdByName: admin?.fullName ?? labels.PLATFORM_ADMIN,
      createdAt,
      updatedAt: createdAt,
      version: 1,
      deliveryNote:
        seed.state === 'SENT'
          ? ctx.text(
              'Uygulama içi bildirim oluşturuldu. E-posta gönderimi bu projede yapılmaz.',
              'In-app notification created. This project does not send email.',
            )
          : ctx.text('Henüz gönderilmedi.', 'Not sent yet.'),
    };
  });
}

function recipientEstimate(seed: CampaignSeed, users: readonly MockUser[]): number {
  if (seed.audience === 'all') return users.length;
  const role = seed.role;
  return role === null ? 0 : users.filter((user) => user.roles.includes(role)).length;
}
