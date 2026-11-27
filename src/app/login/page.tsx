import Login from "@/components/login-form";
export default function LoginPage() {
  const enabled =
    process.env.NODE_ENV !== "production" &&
    process.env.DEMO_LOGIN_ENABLED === "true";
  return (
    <Login
      demoAccounts={
        enabled
          ? [
              {
                role: "Admin",
                email: "admin@media.local",
                password: "Demo@12345",
              },
              {
                role: "User",
                email: "minh.nhat@avora.local",
                password: "Avora@12345",
              },
            ]
          : []
      }
    />
  );
}
