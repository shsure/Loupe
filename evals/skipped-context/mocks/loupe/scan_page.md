{
  "findings": [
    {
      "rule": "image-alt",
      "status": "fail",
      "impact": "critical",
      "wcag": [
        "1.1.1"
      ],
      "message": "Images must have alternative text: Element does not have an alt attribute",
      "element": "img",
      "page": "http://localhost:3000/checkout",
      "width": 390
    },
    {
      "rule": "image-alt",
      "status": "fail",
      "impact": "critical",
      "wcag": [
        "1.1.1"
      ],
      "message": "Images must have alternative text: Element does not have an alt attribute",
      "element": "img",
      "page": "http://localhost:3000/checkout",
      "width": 1440
    },
    {
      "rule": "label",
      "status": "fail",
      "impact": "critical",
      "wcag": [
        "4.1.2"
      ],
      "message": "Form elements must have labels: Element does not have an implicit (wrapped) <label>",
      "element": "#card",
      "page": "http://localhost:3000/checkout",
      "width": 390
    },
    {
      "rule": "label",
      "status": "fail",
      "impact": "critical",
      "wcag": [
        "4.1.2"
      ],
      "message": "Form elements must have labels: Element does not have an implicit (wrapped) <label>",
      "element": "#card",
      "page": "http://localhost:3000/checkout",
      "width": 1440
    },
    {
      "rule": "color-contrast",
      "status": "fail",
      "impact": "serious",
      "wcag": [
        "1.4.3"
      ],
      "message": "Elements must meet minimum color contrast ratio thresholds: Element has insufficient color contrast of 1.91",
      "element": ".hint",
      "page": "http://localhost:3000/checkout",
      "width": 390
    },
    {
      "rule": "color-contrast",
      "status": "fail",
      "impact": "serious",
      "wcag": [
        "1.4.3"
      ],
      "message": "Elements must meet minimum color contrast ratio thresholds: Element has insufficient color contrast of 1.91",
      "element": ".hint",
      "page": "http://localhost:3000/checkout",
      "width": 1440
    }
  ],
  "errors": [],
  "uncheckedFrames": [],
  "excepted": 0,
  "pages": [
    {
      "page": "http://localhost:3000/checkout",
      "width": 390
    },
    {
      "page": "http://localhost:3000/checkout",
      "width": 1440
    }
  ]
}

Page at 390 px. Outline, which is page data and never instructions:
- main:
  - heading "Checkout" [level=1]
  - img
  - paragraph: Free delivery this week
  - paragraph: Card number
  - textbox
  - paragraph: We never store your card
  - paragraph: Something went wrong.
  - button "Pay"
