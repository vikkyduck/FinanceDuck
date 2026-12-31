import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "dist-server/**", ".claude/**", ".local/**", ".agents/**", "_supabase_archive/**", "coverage/**", "node_modules/**"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      // Классические правила хуков. Правила React Compiler, которые react-hooks 7 добавил
      // в recommended, находят 46 мест: включать их отдельной задачей вместе с правкой кода.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    // SQL только с параметрами: текст из формы не может стать частью команды.
    // Исключение оформляется строкой eslint-disable с объяснением, откуда берётся значение.
    files: ["server/**/*.ts", "shared/**/*.ts"],
    ignores: ["**/*.test.ts", "server/test/**"],
    rules: {
      "no-restricted-properties": ["error", {
        object: "sql", property: "raw",
        message: "sql.raw вставляет текст в запрос как есть. Значения передавайте через sql`...${value}...`.",
      }],
      "no-restricted-syntax": ["error", ...[
        "TemplateLiteral[expressions.length>0]",
        "BinaryExpression[operator='+']",
      ].map((argument) => ({
        selector: `CallExpression[callee.property.name=/^(query|execute)$/] > ${argument}`,
        message: "Запрос собран подстановкой в строку. Используйте sql`...${value}...` или параметры $1, $2.",
      }))],
    },
  },
);
