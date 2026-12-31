# Branches

A branch is a church location. This covers adding one, appointing its leadership, keeping its details current, and what each branch can see of the others.

<div class="screenshot-window screenshot-light">

![Branches page showing all church locations](/screenshots/branches.png)

</div>

<div class="screenshot-window screenshot-dark">

![Branches page in dark mode showing all church locations](/screenshots/branches-dark.png)

</div>

## Adding a branch

Click **New Branch**. The region has to exist first, so [create the region](/your-church/regions) before the branch that sits in it.

<FeatureVideo id="adding-a-branch" title="Naming a branch and putting it in a region" />

| Field | Required | Notes |
|-------|----------|-------|
| Branch name | Yes | Unique within its region |
| Region | Yes | Must already exist |
| Branch type | Yes | Main, Satellite, Cell, Campus or Online |
| City | No | Shown on the branch card |
| Address | No | Full street address |
| Phone | No | Must not be used by another branch |
| Email | No | Must not be used by another branch |
| Established date | No | Kept as a historical record |

Bringing a branch into existence, or closing one, is reserved to administrators of the whole church. Someone who administers a single branch can change its details and appoint its leadership, but cannot create or close branches.

## Appointing branch leadership

Open the branch and use **Current Leadership**.

A branch has **one Main Pastor at a time**, and any number of Ministers alongside them. Only people who already exist as members can be appointed. Each appointment records a start date, and an end date when it finishes, which builds up the branch's leadership history rather than overwriting it.

::: tip Leadership is an office, with one exception
Being Main Pastor is a post, not a set of permissions. It does not by itself grant access to anything.

The exception is safeguarding. The current Main Pastor automatically gains sight of their branch's [safeguarding concerns](/care/concerns), and loses it again when the appointment ends. A Minister does not get this, even when they hold otherwise identical access.
:::

Appointing or ending leadership is a permissions change, so it needs someone who can manage access for that branch. See [Roles and access](/people/roles-and-access).

## Your own branch

**My Branch** in the sidebar opens your own branch directly, without going through the list.

<div class="screenshot-window screenshot-light">

![My Branch page showing branch details, current leadership, and quick actions](/screenshots/my-branch.png)

</div>

<div class="screenshot-window screenshot-dark">

![My Branch page in dark mode showing branch details, current leadership, and quick actions](/screenshots/my-branch-dark.png)

</div>

It shows the branch's city, address and contact details, how many members it has, who currently leads it, and shortcuts through to its members, fellowships and reports. Attendance settings, including self check-in, are set here too. See [Taking attendance](/services/taking-attendance#setting-up-self-check-in-for-your-branch).

## Editing a branch's details

Open the branch from the Branches page to change its name, type, contact details or region.

## Finding a branch

Use the regions dropdown at the top to narrow the list. For a church with locations in several countries this is the difference between a usable page and a long scroll.

## What each branch can see

Branches are kept separate. Someone at Kharis London Central cannot see members, fellowships, departments or reports belonging to Kharis Accra. Only administrators of the whole church see across all of them.

This separation is enforced centrally rather than by hiding things on screen, so it holds however the data is reached.

## Closing a branch

Use **Deactivate** on the branch card.

Nothing is deleted. Member records, attendance history and everything else belonging to that branch are kept, and it continues to appear in historical reports. It simply stops showing up in the active lists.
