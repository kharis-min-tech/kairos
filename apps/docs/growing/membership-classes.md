# Membership classes

This is where you run the four-week membership class: scheduling it, admitting people onto it, marking their work, and graduating them.

It matters more than most screens, because graduating this class is the one thing that makes somebody a Member of the church in the formal sense.

::: warning What "Member" means here
In this church, a Member is specifically somebody who has completed the four-week membership class and received their certificate. Nothing else confers it. Attending every Sunday for a year does not. Serving in a department does not. Leading a fellowship does not. Completing the New Believers programme does not. Signing up for an account certainly does not.

Everybody with a record in iKharis is listed in the directory and counted in attendance, because they are part of the church and need to be counted. But the **Members** figure on the dashboard and in reports counts class graduates, and the **Returners** figure counts the faithful regulars who have not done the class yet. Both are real; they are not the same number.
:::

## Who runs it

The programme is **church-wide**, not per-branch. Cohorts draw from every branch, so there is no branch grant that could describe authority over one.

| Who | What they can do |
|-----|-----------------|
| **Membership Admin** (church-scoped grant) | Everything: create cohorts, schedule sessions, work the interest pool, admit people, mark attendance and homework, record the final test, graduate the cohort |
| **Membership Champion** (per-branch grant) | Read-only. Sees their own branch's waitlist and admitted members, and receives that branch's membership notifications. Cannot create cohorts or mark anything. |
| **Fellowship and department leaders** | See the class progress of their own group members only |
| **Whoever runs iKharis for the church** | Everything |
| **Everybody else** | Browse cohorts, express interest, follow their own progress |

::: tip A Branch System Admin is not a Membership Admin
Because the programme is church-scoped, a branch grant does not reach it, no matter how many branches somebody administers. The Membership Admin grant has to be given explicitly. See [Roles and access](/people/roles-and-access).
:::

## Enrolment is not self-service

This is the part that most often surprises people. A member cannot put themselves into a cohort. The route in is always:

<FeatureVideo id="admitting-to-a-cohort" title="Taking somebody out of the pool and into an intake" />

1. **The member expresses interest.** One tap from the Membership page. This puts them in the **interest pool**, which is not attached to any cohort.
2. **An admin admits them.** From the pool, a Membership Admin picks people and admits them into a specific cohort.

The pool being cohort-independent is the point: somebody can say "yes, I want to do this" the week they decide, without having to wait for a cohort to be scheduled or guess which one they will be able to attend.

Expressing interest is refused if the person has already completed the class, or already has an open enrolment.

### The waiting window

An entry in the pool lasts **180 days**, so roughly six months. After that it lapses, and the list you are looking at will already have dropped it.

That window is why it is worth running cohorts regularly. Somebody who said yes in January and heard nothing has gone by July, and expressing interest a second time is a much harder ask than the first.

If somebody's interest does lapse and they still want to do the class, they express interest again and the six months start over.

### Admitting people

Open the cohort and admit people from the waitlist. A few things to expect:

- You cannot admit into a cohort that is completed or cancelled, or one whose enrolment you have closed.
- Anybody who has already done the class is left out of the list, so you cannot put somebody through it twice by accident.
- If somebody is already on another cohort, you are told rather than having them quietly moved.
- Clicking admit twice on the same person does no harm.
- You can admit somebody who never went through the pool at all, which is what you want for the person who signed up on paper at the welcome desk.

To take somebody off a cohort, withdraw them with a reason: stopped attending, withdrew, moved away, deferred to the next cohort, or other. The member can also withdraw themselves. Somebody who has already graduated cannot be withdrawn.

## Cohorts

A cohort is one run of the class. Create it from **Membership**, then schedule its sessions.

| Field | Notes |
|-------|-------|
| Name | Required |
| Description | Optional |
| Start date | Required |
| Graduation date | The induction or certificate ceremony |
| Final test deadline | Optional; if set, a test taken after it does not count |
| Status | Planned, Active, Completed, or Cancelled |
| Enrolment open | Turn off to stop admissions without cancelling the cohort |
| Homework pass mark | Out of 100, defaults to 50 |
| Quiz pass mark | Out of 100, defaults to 50 |
| Final test pass mark | Out of 100, defaults to 50 |

Pass marks live on the cohort, so a particular run can set its own bar. Changing a pass mark later does **not** re-grade work already marked: a pass or fail is decided and stored at the moment you enter the score.

A cohort cannot be deleted while anybody is still enrolled in it. Even then nothing is erased: the record of who attended and how they did survives.

### Sessions

Every cohort has **four** sessions, numbered 1 to 4. This is fixed and not configurable. Each session takes a title, a date, a location, an optional teacher, and notes.

Naming somebody as a session's teacher is a scheduling fact and nothing more. It confers no permissions. Marking is done by admins.

## Marking the register

Open a session and record, per person:

- Attended, yes or no
- Homework score, which sets a pass or fail against the cohort's homework pass mark
- Quiz score, which sets a pass or fail against the cohort's quiz pass mark
- Notes

The final test is recorded once per person, not per session, along with the date it was taken. The induction is recorded as attended or not.

## Graduating

Graduation is gated. A person is ready only when **all six** of these are true:

1. They attended every scheduled session
2. They passed the homework for every session
3. They passed the quiz for every session
4. They passed the final test
5. They took the final test on or before the deadline, if the cohort set one
6. They attended the induction

If you try to graduate somebody who is not ready, iKharis refuses and tells you which of the six is outstanding, per person, so you can see at a glance who is waiting on what.

::: tip Scheduled, not theoretical
"Every session" means every session you actually scheduled. If a cohort only ever got two sessions on the calendar, readiness only asks about those two. Schedule all four before you start marking.
:::

### The override

An admin can graduate somebody who is not ready, but must give a written reason, which is stored on their record. Use it for the genuine edge cases, such as somebody who sat a session at another branch, and not to clear a backlog.

### What graduation does

Graduating writes the date they completed the class onto their record. That date is the thing that makes somebody a confirmed Member, and it is what the Members figure in your reports counts.

There is also a manual override on the member record itself, which exists for long-standing members who did the class years before iKharis.

## Notifications

Four moments generate a notification to the member's branch Main Pastor and to that branch's Membership Champions:

- Somebody joins the waitlist
- Somebody is admitted into a cohort
- Somebody graduates
- Somebody withdraws, or their interest lapses

## What a member sees

From **Membership**, with no grant at all, a member can:

- Browse cohorts and their session schedules
- Express interest, and withdraw it
- See their own enrolment, their marks, and exactly what is still outstanding before they can graduate
- See the date they completed the class, once they have
