import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

import { ApiError } from '../../../../core/api/api-error';
import { AuthFacade } from '../../../../core/auth/auth.facade';
import { Role } from '../../../../core/auth/permission.model';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppFormFieldComponent } from '../../../../shared/components/app-form-field/app-form-field.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { AppInputComponent } from '../../../../shared/components/app-input/app-input.component';
import { AppLanguageSwitchComponent } from '../../../../shared/components/app-language-switch/app-language-switch.component';
import { SERVER_MESSAGE_LANG } from '../../../../core/i18n/api-error-i18n';
import { I18n } from '../../../../core/i18n/i18n.service';

interface DemoAccount {
  readonly email: string;
  readonly role: Role;
}

/**
 * AI_CONTEXT.md §9 ile birebir aynı demo hesaplar. Rol adı `roles.<ROL>`,
 * kısa açıklama `login.demo.<ROL>` anahtarından çevrilir.
 */
const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { email: 'student@adaptif.dev', role: 'STUDENT' },
  { email: 'instructor@adaptif.dev', role: 'INSTRUCTOR' },
  { email: 'specialist@adaptif.dev', role: 'ASSESSMENT_SPECIALIST' },
  { email: 'manager@adaptif.dev', role: 'PROGRAM_MANAGER' },
  { email: 'observer@adaptif.dev', role: 'OBSERVER' },
  { email: 'admin@adaptif.dev', role: 'PLATFORM_ADMIN' },
];

const DEMO_PASSWORD = 'demo1234';

/**
 * Giriş ekranı.
 * Demo hesap seçici, değerlendiricinin rol farklarını hızlıca denemesini sağlar.
 */
@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AppButtonComponent,
    AppFormFieldComponent,
    AppIconComponent,
    AppInputComponent,
    AppLanguageSwitchComponent,
    ReactiveFormsModule,
    TranslocoPipe,
  ],
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss',
})
export class LoginPage {
  private readonly formBuilder = inject(FormBuilder);
  private readonly auth = inject(AuthFacade);
  private readonly route = inject(ActivatedRoute);
  private readonly i18n = inject(I18n);

  readonly demoAccounts = DEMO_ACCOUNTS;

  readonly form = this.formBuilder.nonNullable.group({
    email: ['student@adaptif.dev', [Validators.required, Validators.email]],
    password: [DEMO_PASSWORD, [Validators.required, Validators.minLength(6)]],
  });

  private readonly submittedState = signal(false);
  readonly submitted = this.submittedState.asReadonly();
  readonly isSubmitting = this.auth.isAuthenticating;
  readonly error = this.auth.error;

  /**
   * Giriş hatası. Sunucu henüz mesaj anahtarı göndermiyorsa ve ham mesaj başka
   * dildeyse, genel "oturum sona erdi" metni YANILTICI olurdu (kullanıcı zaten
   * giriş yapmaya çalışıyor) — bunun yerine girişe özgü genel metin gösterilir.
   */
  readonly errorMessage = computed(() => {
    const error = this.error();
    if (!error) return null;
    const untranslatedLogin =
      error.code === 'UNAUTHORIZED' &&
      !error.messageKey &&
      this.i18n.lang() !== SERVER_MESSAGE_LANG;
    return untranslatedLogin ? this.i18n.t('login.errors.failed') : error.message;
  });

  get emailControl() {
    return this.form.controls.email;
  }

  get passwordControl() {
    return this.form.controls.password;
  }

  useDemoAccount(account: DemoAccount): void {
    this.form.setValue({ email: account.email, password: DEMO_PASSWORD });
    this.submit();
  }

  submit(): void {
    this.submittedState.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') ?? '/learning/dashboard';

    this.auth.login(this.form.getRawValue(), returnUrl).subscribe({
      // Hata durumu store'da tutulur ve şablonda gösterilir; burada ek işlem gerekmez.
      error: (_error: ApiError) => undefined,
    });
  }
}
