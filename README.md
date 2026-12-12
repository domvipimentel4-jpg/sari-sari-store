# Sari-sari Store

Sari-sari Store is a mobile app that helps small neighborhood store owners run their store from one place. It keeps track of the products on the shelf, records sales, and keeps a ledger of the credit (utang) that regular customers take and pay back, so owners no longer need a paper notebook.

Each store creates its own account with a mobile number and a 4-digit PIN. Its data is saved in the cloud with Supabase, so it is still there after closing the app or changing phones, and one store can never see another store's data. The dashboard shows the day's sales, the money customers still owe, and the products that are running low, and it updates right away when something changes.

Built with Expo and React Native. The design follows a Stitch AI prototype.

## Features

- **Splash screen** that opens the app and checks if someone is already logged in
- **Register and log in** with a mobile number and a 4-digit PIN. The mobile number is 10 digits after +63 and must start with 9. A "Remember my mobile number" option fills it in next time, and the login stays saved until you tap Log Out.
- **Cloud status** line on the login page that shows if Supabase can be reached
- **Dashboard** with Sales Today, Active Credit, Paid Today, and Stock Value, plus Low Stock and Who Owes You cards with count badges and a **View all** popup. It updates right away when you sell, restock, or record a payment.
- **Sales History**: see the total and number of sales for each day, and tap a day to see every sale with its time
- **Inventory**: add, restock, sell, and delete products, with search, category filters, low-stock badges, and an estimated stock value. The banner, search box, and filters stay in place while only the product list scrolls.
- **Credit ledger**: add customers (with an optional note of what they took), add credit, record payments, and see each customer's history. The banner and search box stay fixed while only the customer list scrolls.
- **Profile**: choose a profile photo from the gallery (it also shows in the top-right circle on every tab), edit the store name, owner name, address, and operating hours, update the PIN, and log out. It shows whether the store is open or closed based on its hours.
- **Loading screens** on the Dashboard, Inventory, Credit, and Profile
- **Separate data for each store**: a store can only see its own data

## Tech stack

- Expo SDK 57, React Native 0.86, React 19, TypeScript
- Expo Router (file-based navigation)
- Zustand (state management)
- Supabase (authentication and Postgres database) with `@supabase/supabase-js`
- AsyncStorage and `react-native-url-polyfill`
- `expo-image-picker` and `expo-image-manipulator` (profile photo)

## State management (Zustand)

The app uses three Zustand stores in `src/store/`:

| Store               | What it holds                                                               |
| ------------------- | --------------------------------------------------------------------------- |
| `useInventoryStore` | products and sales (add, remove, restock, sell)                             |
| `useCreditStore`    | customers, balances, and history (add customer, add credit, record payment) |
| `useProfileStore`   | the profile photo                                                           |

Screens read from the stores, so a change in one screen shows up in the others without a refresh. For example, selling an item in Inventory updates Sales Today, Stock Value, and Sales History on the Dashboard. Each store loads its data from Supabase, saves changes back, and is cleared on login and logout so one store never sees another store's data.

## Project structure

```
src/
  app/          Screens (Expo Router)
    index.tsx     Splash screen
    login.tsx     Log in and register
    profile.tsx   Store profile and settings
    (tabs)/       Dashboard, Inventory, and Credit tabs
  components/   Reusable UI (header, popups, loading screen, cloud status)
  constants/    Theme colors and spacing
  lib/          Supabase client, auth, saving and loading lists, helpers
  store/        Zustand stores (inventory, credit, profile)
```

## Getting started

### Requirements

- Node.js 20.19.4 or newer, 22.13 or newer, or 24.3 or newer (needed by React Native 0.86)
- A free Supabase account
- Expo Go on a phone, or an Android emulator (Android Studio), or just a web browser

### 1. Install

```bash
git clone https://github.com/domvipimentel4-jpg/sari-sari-store.git
cd sari-sari-store
npm install
```

### 2. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Go to **Authentication**, then **Sign In / Providers**, then **Email**, and turn **Confirm email** off. The app builds a login email from the mobile number, so nobody can confirm it.
3. Open the **SQL Editor** and run this:

```sql
create table public.store_lists (
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  data jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, name)
);

alter table public.store_lists enable row level security;

grant select, insert, update, delete on public.store_lists to authenticated;

create policy "Users read their own lists"
  on public.store_lists for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users add their own lists"
  on public.store_lists for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users update their own lists"
  on public.store_lists for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users delete their own lists"
  on public.store_lists for delete
  to authenticated
  using (auth.uid() = user_id);
```

4. In **Project Settings**, then **API Keys**, copy the **Project URL** and the **Publishable key**.

### 3. Add your keys

Create a file named `.env` in the project folder:

```
EXPO_PUBLIC_SUPABASE_URL=your-project-url
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Only use the publishable key in the app. Never put the secret key or the database password in this project. The `.env` file is not uploaded to GitHub.

### 4. Run the app

```bash
npx expo start -c
```

Then press:

- `w` to open it in the browser
- `a` to open it on an Android emulator
- `r` to reload

This project uses Expo SDK 57, so it needs Expo Go 57. When you press `a`, Expo offers to install the matching version.

## How the data is saved

The app saves each store's lists (products, sales, and credit customers) in a Supabase table called `store_lists`, with Row Level Security so each logged-in store can only read and change its own rows. Each store gets one row per list: `items`, `sales`, `customers`, and `profile_photo`. Store accounts are kept in Supabase Auth.

## Business rules

- **Estimated value** = stock x price, added up for all products
- **Low stock** means 8 or fewer left
- **Selling** is only allowed when the quantity is within the current stock, and it records a sale
- **Sales Today** adds up the sales made today
- **Sales History** groups every recorded sale by day, newest day first
- **Active credit** adds up the balances of customers who still owe
- A payment cannot be more than the customer's balance
- A mobile number must be 10 digits and start with 9 (checked on the form and again when the account is created)

## Known limitations

- The PIN has only 4 digits and the app has no PIN recovery. This is fine for a class project but not for a real store.
- Supabase free projects pause after about a week without use. Open the Supabase dashboard to restore the project if the app shows "Cloud offline".
- The profile photo is resized to 256 px and saved inside the database, so it is small and low quality on purpose.
- Sales History shows the total and time of each sale, but not which products were sold.

## License

MIT. See the [LICENSE](LICENSE) file.
