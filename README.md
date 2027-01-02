# Tankhwise

*Tankhwah* (salary) + *wise*. A salary calculator for India that turns a CTC into the amount that reaches your bank.

## What it does

- **In-hand:** enter a monthly salary and answer two questions to see take-home pay, with an optional full breakdown and the CTC needed for a target in-hand amount
- **Payslip:** an estimated salary slip as a PDF, with your company logo
- **Compare offers:** two job offers side by side by take-home pay
- **Tax:** old and new regimes with HRA, 80C, 80D, NPS and home loan, plus the break-even deduction
- **PF:** balance projection to retirement with the pension (EPS) share

Works on phones, in light and dark mode, with no sign-up. Salary details stay in the browser.

## Run it

Open `index.html` in a browser. There is nothing to install or build.

## Test it

```
node --test
```

## Structure

| File | Purpose |
|---|---|
| `js/engine.js` | All salary, tax and PF calculations. No page code. |
| `js/payslip.js` | Salary slip drawing and PDF export |
| `js/app.js` | Inputs, results and the chart |
| `styles.css` | Design and themes |
| `tests/` | Tests for the calculations and the PDF |

To update for a new Budget, edit `RULES` and `STATES` at the top of `js/engine.js`.

## Put it online

Push the folder to GitHub, then choose **Settings > Pages > Deploy from a branch**. Netlify and Vercel also work with no configuration.

Estimates only, not tax advice. Rates are for FY 2026-27.
