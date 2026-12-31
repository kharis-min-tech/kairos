/**
 * Gift Aid, from the donor's side.
 *
 * The API for this has existed for a while — `GET/POST /api/gift-aid/me` and
 * `POST /api/gift-aid/me/withdraw`, gated on nothing but being signed in — and
 * had no screen on either client. Only the admin register and the public
 * pre-rollout form were built, so a member who uses the app and not the website
 * could not Gift Aid their giving at all. That is a money and compliance gap
 * rather than a missing convenience: an undeclared donor is 25% the charity
 * does not reclaim.
 *
 * Three things this screen must get right, because HMRC cares about all of them:
 *
 *   1. **The wording is fetched, never typed here.** `/api/public/gift-aid/
 *      declaration-text` renders it from the same function that stamps the
 *      stored row, so the text the donor agreed to and the text on the record
 *      cannot drift. Hard-coding it here would be the second copy.
 *   2. **The tick box starts empty.** HMRC accepts a tick only if it was not
 *      pre-ticked, which is why the request type carries
 *      `confirmedDeclaration: true` as a literal — the tick IS the declaration,
 *      not a flag beside one.
 *   3. **Changing a declaration is cancel-and-remake**, HMRC 3.30.1, not an
 *      edit. `canDeclare` goes false while one is in force and the screen
 *      offers "update" — which posts a new declaration and supersedes the old.
 *
 * Field widths come from HMRC's Charities Online schedule and are enforced by
 * the API's Zod schema; `maxLength` here just stops a donor typing past them.
 */
import { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Check, HeartHandshake, ShieldCheck } from 'lucide-react-native';
import {
  Button,
  Card,
  Input,
  Badge,
  EmptyState,
  spacing,
  radii,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import {
  GIFT_AID_TITLE_OPTIONS,
  GIFT_AID_TITLE_MAX,
  GIFT_AID_NAME_MAX,
  GIFT_AID_BANK_NAME_MAX,
  GIFT_AID_COVERAGE_LABEL,
  fitsScheduleNameColumn,
  isUkPostcode,
  type GiftAidCoverage,
} from '@kairos/types';
import { api } from '@/lib/api-client';
import { alert } from '@/lib/alert';
import { useAuthStore } from '@/store/auth';
import { formatDate, formatShortDate } from '@kairos/core';

/** The two coverages a donor may choose. `single` is an admin-entry case. */
const COVERAGE_CHOICES: GiftAidCoverage[] = ['past_and_future', 'future'];

export default function GiftAid() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);

  const status = useQuery({
    queryKey: ['gift-aid', 'me'],
    queryFn: async () => (await api.giftAid.me()).data ?? null,
  });

  // The agreed wording, from the one renderer that also stamps the row.
  const text = useQuery({
    queryKey: ['gift-aid', 'declaration-text'],
    staleTime: 60 * 60 * 1000,
    queryFn: async () => (await api.giftAid.declarationText()).data ?? null,
  });

  const [formOpen, setFormOpen] = useState(false);

  if (status.isLoading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Header onBack={() => router.back()} />
        <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xl }} />
      </SafeAreaView>
    );
  }

  const active = status.data?.active ?? null;
  const canDeclare = status.data?.canDeclare ?? true;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Header onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={status.isFetching}
            onRefresh={() => status.refetch()}
            tintColor={c.primary}
          />
        }
      >
        {!formOpen ? (
          <>
            <View style={styles.intro}>
              <View style={styles.introIcon}>
                <HeartHandshake color={c.primary} size={20} strokeWidth={1.5} />
              </View>
              <Text style={styles.introTitle}>Make your giving worth 25% more</Text>
              <Text style={styles.introBody}>
                If you pay UK tax, {text.data?.charityName ?? 'the church'} can reclaim 25p from
                HMRC on every £1 you give, at no extra cost to you.
              </Text>
            </View>

            {active ? (
              <ActiveDeclaration
                declaration={active}
                onWithdrawn={() => qc.invalidateQueries({ queryKey: ['gift-aid', 'me'] })}
              />
            ) : (
              <Card padding="md">
                <EmptyState
                  title="No declaration yet"
                  message="Make a Gift Aid declaration and we can reclaim tax on gifts you have already given, as well as on everything you give from now on."
                />
              </Card>
            )}

            <Button
              label={canDeclare ? 'Make a Gift Aid declaration' : 'Update my details'}
              onPress={() => setFormOpen(true)}
            />

            {!canDeclare ? (
              <Text style={styles.footnote}>
                HMRC does not allow a declaration to be edited in place. Updating replaces the one
                above with a new declaration; everything already claimed stands.
              </Text>
            ) : null}

            {(status.data?.history ?? []).length > 0 ? (
              <View style={styles.historyBlock}>
                <Text style={styles.sectionTitle}>Earlier declarations</Text>
                {(status.data?.history ?? []).map((h) => (
                  <Card key={h.id} padding="md" style={styles.historyRow}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.historyTitle}>
                        {GIFT_AID_COVERAGE_LABEL[h.coverage as GiftAidCoverage] ?? h.coverage}
                      </Text>
                      <Text style={styles.historyMeta}>
                        {h.declaredAt ? formatShortDate(h.declaredAt) : ''}
                      </Text>
                    </View>
                    <Badge label={h.status} variant="neutral" size="sm" />
                  </Card>
                ))}
              </View>
            ) : null}
          </>
        ) : (
          <DeclarationForm
            defaults={{
              firstName: user?.firstName ?? '',
              lastName: user?.lastName ?? '',
              email: user?.email ?? '',
            }}
            declarationTexts={text.data?.texts ?? null}
            notes={text.data?.notes ?? null}
            onCancel={() => setFormOpen(false)}
            onDone={() => {
              setFormOpen(false);
              qc.invalidateQueries({ queryKey: ['gift-aid', 'me'] });
            }}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({ onBack }: { onBack: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  return (
    <View style={styles.headerBar}>
      <Pressable onPress={onBack} hitSlop={8}>
        <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
      </Pressable>
      <Text style={styles.headerTitle}>Gift Aid</Text>
      <View style={{ width: 24 }} />
    </View>
  );
}

function ActiveDeclaration({
  declaration,
  onWithdrawn,
}: {
  declaration: NonNullable<NonNullable<Awaited<ReturnType<typeof api.giftAid.me>>['data']>['active']>;
  onWithdrawn: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();

  const withdraw = useMutation({
    mutationFn: async () => (await api.giftAid.withdraw()).data!,
    onSuccess: onWithdrawn,
    onError: (e: Error) => alert.info('Could not cancel', e.message),
  });

  async function confirmWithdraw() {
    const ok = await alert.confirm({
      title: 'Cancel your declaration?',
      message:
        'We will stop reclaiming tax on gifts you make from now on. Tax already reclaimed on earlier gifts is unaffected.',
      confirmLabel: 'Cancel declaration',
      destructive: true,
    });
    if (ok) withdraw.mutate();
  }

  return (
    <Card padding="md" style={styles.activeCard}>
      <View style={styles.activeHead}>
        <ShieldCheck color={c.successText} size={18} strokeWidth={1.5} />
        <Text style={styles.activeTitle}>Declaration in force</Text>
      </View>
      <Text style={styles.activeCoverage}>
        {GIFT_AID_COVERAGE_LABEL[declaration.coverage as GiftAidCoverage] ?? declaration.coverage}
      </Text>
      {declaration.declaredAt ? (
        <Text style={styles.activeMeta}>
          Declared {formatDate(declaration.declaredAt, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </Text>
      ) : null}
      <Text style={styles.activeMeta}>
        {[declaration.addressLine1, declaration.city, declaration.postcode]
          .filter(Boolean)
          .join(', ')}
      </Text>
      <Pressable onPress={confirmWithdraw} disabled={withdraw.isPending} hitSlop={6}>
        <Text style={styles.cancelLink}>
          {withdraw.isPending ? 'Cancelling…' : 'Cancel my declaration'}
        </Text>
      </Pressable>
    </Card>
  );
}

function DeclarationForm({
  defaults,
  declarationTexts,
  notes,
  onCancel,
  onDone,
}: {
  defaults: { firstName: string; lastName: string; email: string };
  declarationTexts: Record<string, string> | null;
  notes: string | null;
  onCancel: () => void;
  onDone: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();

  const [title, setTitle] = useState('');
  const [firstName, setFirstName] = useState(defaults.firstName);
  const [lastName, setLastName] = useState(defaults.lastName);
  const [bankAccountName, setBankAccountName] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [postcode, setPostcode] = useState('');
  const [coverage, setCoverage] = useState<GiftAidCoverage>('past_and_future');
  // Starts false, and nothing may pre-set it: HMRC accepts a tick box only if
  // it was not pre-ticked.
  const [confirmed, setConfirmed] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const declare = useMutation({
    mutationFn: async () =>
      (
        await api.giftAid.declare({
          title: title || undefined,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          bankAccountName: bankAccountName.trim() || undefined,
          addressLine1: addressLine1.trim(),
          addressLine2: addressLine2.trim() || undefined,
          city: city.trim() || undefined,
          postcode: postcode.trim() || undefined,
          countryCode: 'GB',
          email: defaults.email || undefined,
          coverage,
          confirmedDeclaration: true,
        })
      ).data!,
    onSuccess: onDone,
    onError: (e: Error) => alert.info('Declaration not saved', e.message),
  });

  const postcodeError =
    submitted && !isUkPostcode(postcode.trim())
      ? 'Enter a valid UK postcode — HMRC requires one for a UK donor'
      : null;
  const errors = {
    firstName: submitted && !firstName.trim() ? 'Your first name is required' : null,
    lastName: submitted && !lastName.trim() ? 'Your last name is required' : null,
    addressLine1:
      submitted && !addressLine1.trim()
        ? 'Your house name or number and street are required'
        : null,
    postcode: postcodeError,
  };

  // A name past HMRC's 35-character column is still a valid declaration — it
  // just cannot be entered on a claim as given. So this warns, and never blocks.
  const nameTooLongForClaim =
    firstName.trim() !== '' &&
    lastName.trim() !== '' &&
    !fitsScheduleNameColumn(firstName, lastName);

  function submit() {
    setSubmitted(true);
    if (!firstName.trim() || !lastName.trim() || !addressLine1.trim()) return;
    if (!isUkPostcode(postcode.trim())) return;
    if (!confirmed) return;
    declare.mutate();
  }

  return (
    <View style={styles.form}>
      <Text style={styles.sectionTitle}>Your details</Text>

      <View style={styles.titleRow}>
        {['', ...GIFT_AID_TITLE_OPTIONS].map((t) => (
          <Pressable
            key={t || 'none'}
            onPress={() => setTitle(t)}
            style={[styles.titleChip, title === t ? styles.titleChipOn : null]}
          >
            <Text style={[styles.titleChipText, title === t ? styles.titleChipTextOn : null]}>
              {t || 'None'}
            </Text>
          </Pressable>
        ))}
      </View>

      <Input
        label="First name"
        value={firstName}
        onChangeText={setFirstName}
        maxLength={GIFT_AID_NAME_MAX}
        error={errors.firstName}
        autoCapitalize="words"
      />
      <Input
        label="Last name"
        value={lastName}
        onChangeText={setLastName}
        maxLength={GIFT_AID_NAME_MAX}
        error={errors.lastName}
        autoCapitalize="words"
      />
      {nameTooLongForClaim ? (
        <Text style={styles.warnLine}>
          Your full name is longer than the {GIFT_AID_NAME_MAX} characters HMRC&apos;s claim form
          allows. You can still declare — finance will shorten it on the claim.
        </Text>
      ) : null}
      <Input
        label="Name on your bank account (optional)"
        value={bankAccountName}
        onChangeText={setBankAccountName}
        maxLength={GIFT_AID_BANK_NAME_MAX}
        autoCapitalize="characters"
        placeholder="MR M T JONES"
      />

      <Text style={styles.sectionTitle}>Your home address</Text>
      <Text style={styles.sectionHint}>
        HMRC requires your home address, not a work or church address.
      </Text>
      <Input
        label="House name or number and street"
        value={addressLine1}
        onChangeText={setAddressLine1}
        maxLength={200}
        error={errors.addressLine1}
      />
      <Input
        label="Address line 2 (optional)"
        value={addressLine2}
        onChangeText={setAddressLine2}
        maxLength={200}
      />
      <Input label="Town or city" value={city} onChangeText={setCity} maxLength={100} />
      <Input
        label="Postcode"
        value={postcode}
        onChangeText={setPostcode}
        maxLength={10}
        autoCapitalize="characters"
        error={errors.postcode}
      />

      <Text style={styles.sectionTitle}>What this covers</Text>
      {COVERAGE_CHOICES.map((choice) => (
        <Pressable
          key={choice}
          onPress={() => setCoverage(choice)}
          style={[styles.choiceRow, coverage === choice ? styles.choiceRowOn : null]}
        >
          <View style={[styles.radio, coverage === choice ? styles.radioOn : null]}>
            {coverage === choice ? <View style={styles.radioDot} /> : null}
          </View>
          <Text style={styles.choiceLabel}>{GIFT_AID_COVERAGE_LABEL[choice]}</Text>
        </Pressable>
      ))}

      {declarationTexts?.[coverage] ? (
        <Card padding="md" style={styles.declarationCard}>
          <Text style={styles.declarationText}>{declarationTexts[coverage]}</Text>
        </Card>
      ) : null}

      <Pressable
        onPress={() => setConfirmed((v) => !v)}
        style={styles.tickRow}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: confirmed }}
      >
        <View style={[styles.tickBox, confirmed ? styles.tickBoxOn : null]}>
          {confirmed ? <Check color={c.onPrimary} size={14} strokeWidth={3} /> : null}
        </View>
        <Text style={styles.tickLabel}>
          I confirm the declaration above, and that I am a UK taxpayer.
        </Text>
      </Pressable>
      {submitted && !confirmed ? (
        <Text style={styles.errorLine}>Tick the box to make your Gift Aid declaration</Text>
      ) : null}

      {notes ? <Text style={styles.notes}>{notes}</Text> : null}

      <Button
        label="Make my declaration"
        onPress={submit}
        busy={declare.isPending}
      />
      <Pressable onPress={onCancel} hitSlop={6} style={styles.cancelRow}>
        <Text style={styles.cancelLink}>Not now</Text>
      </Pressable>
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.page },
    headerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    headerTitle: { ...typography.cardTitle, color: c.ink },
    container: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.md,
    },
    intro: { gap: spacing.xs, marginBottom: spacing.xs },
    introIcon: {
      width: 36,
      height: 36,
      borderRadius: radii.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.card,
      marginBottom: spacing.xs,
    },
    introTitle: { ...typography.screenTitle, color: c.ink },
    introBody: { ...typography.body, color: c.inkMuted },
    activeCard: { gap: spacing.xs },
    activeHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    activeTitle: { ...typography.cardTitle, color: c.ink },
    activeCoverage: { ...typography.body, color: c.ink, fontWeight: '600' },
    activeMeta: { ...typography.meta, color: c.inkMuted },
    cancelLink: { ...typography.body, color: c.danger, fontWeight: '600' },
    cancelRow: { alignItems: 'center', paddingVertical: spacing.sm },
    footnote: { ...typography.meta, color: c.inkFaded },
    historyBlock: { gap: spacing.sm, marginTop: spacing.md },
    historyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    historyTitle: { ...typography.body, color: c.ink },
    historyMeta: { ...typography.meta, color: c.inkMuted },
    form: { gap: spacing.md },
    sectionTitle: { ...typography.eyebrow, color: c.inkFaded, marginTop: spacing.sm },
    sectionHint: { ...typography.meta, color: c.inkMuted, marginTop: -spacing.xs },
    titleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    titleChip: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.card,
      minWidth: 56,
      alignItems: 'center',
    },
    titleChipOn: { borderColor: c.primary, backgroundColor: c.primaryTint },
    titleChipText: { ...typography.body, color: c.inkMuted },
    titleChipTextOn: { color: c.primary, fontWeight: '600' },
    choiceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.card,
    },
    choiceRowOn: { borderColor: c.primary },
    choiceLabel: { ...typography.body, color: c.ink, flex: 1 },
    radio: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOn: { borderColor: c.primary },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary },
    declarationCard: { backgroundColor: c.card },
    declarationText: { ...typography.meta, color: c.ink, lineHeight: 20 },
    tickRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    tickBox: {
      width: 22,
      height: 22,
      borderRadius: radii.sm,
      borderWidth: 2,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.card,
    },
    tickBoxOn: { backgroundColor: c.primary, borderColor: c.primary },
    tickLabel: { ...typography.body, color: c.ink, flex: 1 },
    errorLine: { ...typography.meta, color: c.danger },
    warnLine: { ...typography.meta, color: c.goldDark },
    notes: { ...typography.meta, color: c.inkFaded, lineHeight: 18 },
  });
}
