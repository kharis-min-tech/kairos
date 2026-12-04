# Taking attendance

How to record who came to a service, let members check themselves in, and see attendance across the church.

<div class="screenshot-window screenshot-light">

![Service Attendance page showing a list of Sunday services across branches with Check In links](/screenshots/attendance.png)

</div>

<div class="screenshot-window screenshot-dark">

![Service Attendance page in dark mode showing Sunday services with Check In links](/screenshots/attendance-dark.png)

</div>

## Recording a service

Before anyone can be checked in, the service has to exist. Go to **Attendance** and click **Record a service**.

<FeatureVideo id="recording-a-service" title="Creating the service before anyone is checked in" />

| Field | Notes |
|-------|-------|
| Branch | Required |
| Service type | Sunday, Midweek, Special, Prayer Meeting, or Other |
| Date | Required |
| Service title or theme | Optional |
| Preacher | Optional, linked to a member |
| Sermon topic | Optional |
| Expected attendance | Optional |

Save, and the service appears in the list ready to take a register.

You need branch access to record a service. If you cannot see the button, see [Roles and access](/people/roles-and-access).

## Checking people in

Find the service in the list and click **Check In**. Mark each person as **Present**, **Absent** or **Virtual**, and save.

<FeatureVideo id="checking-people-in" title="Marking the register against a branch roster" />

If somebody is attending for the first time, tick **First-Time Visitor** while you check them in. That is what puts them into the first-time visitor figures later, so it is worth doing at the desk rather than trying to reconstruct it afterwards.

## Letting members check themselves in

Members can check themselves in, so the welcome desk is not the only way onto the register. **Check in** appears in everybody's sidebar.

<FeatureVideo id="self-check-in" title="What a member sees on their own phone at the door" />

There are two routes:

- **Tap to check in.** One tap records them at any service whose check-in window is currently open.
- **Scan the desk QR code.** Open the service and show **Self check-in QR** on a screen at the desk. Members scan it from **Check in → Scan QR at the desk**.

The desk code refreshes every 30 seconds. That is what stops someone checking in from home: a screenshot taken last Sunday will not work. The previous code stays valid for a moment after each refresh, so nobody mid-scan gets rejected.

Checking in twice does not create two records.

### Setting up self check-in for your branch

Each branch controls its own, from **My Branch → Attendance settings**.

| Setting | What it does |
|---------|--------------|
| Self check-in enabled | The master switch. Off means neither route works for this branch. |
| Opens before start | How many minutes before the service the window opens |
| Closes after start | How many minutes after the start it closes |
| Late after | How many minutes after the start a check-in counts as **Late** rather than **Present** |

The Late threshold is applied centrally, so it is the same whether somebody tapped, scanned, or was checked in at the desk.

## Recording fellowship meeting attendance

Fellowship attendance is kept inside the fellowship, not on the Attendance page, because it is the leader's register rather than the branch's.

1. Open **Fellowships** and choose the fellowship
2. Go to the meetings tab and click **New Meeting**
3. Set the date, topic and location, and save
4. Open the meeting and mark each member **Present**, **Absent**, **Excused** or **Late**

You can add a note against an individual person if something needs recording.

Fellowship leaders and co-leaders record attendance for their own fellowship. Anyone with branch access can record it for any fellowship in their branch.

## Finding a past service

The list shows every service with its type, theme, date, branch and sermon title. Narrow it with the filters at the top:

- **Type**: Sunday, Midweek, Special, or all of them
- **From and To**: a date range

## Seeing your own attendance

Every member has a private **My Attendance** page in their sidebar, covering the last 12 weeks.

<div class="screenshot-window screenshot-light">

![My Attendance page showing 67% attendance rate, punctuality breakdown, streak, and service history](/screenshots/my-attendance.png)

</div>

<div class="screenshot-window screenshot-dark">

![My Attendance page in dark mode showing attendance rate, punctuality breakdown, and service history](/screenshots/my-attendance-dark.png)

</div>

It shows an attendance rate for the period, how many services they attended out of the total, when they were last seen, a breakdown of Present against Late, Virtual and Missed, their current run of consecutive services, and the full history for the window.

This page is private. Only the member, their pastor and the admin team can see it.

## Seeing attendance across the church

**Reports → Attendance** shows the average attendance rate over the last 8 weeks per branch, with the direction of travel.

For the detailed view, including the per-member heatmap, the attendance frequency bands and the first-time against returning split, open **Attendance → Reports**. See [Attendance reports](/insights/attendance-reports).

Leaders see only their own fellowship or department members.
