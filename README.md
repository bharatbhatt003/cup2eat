# CUP2EAT website

## Website purpose
This is an introductory brand website and product showcase. It is not an e-commerce store.
There is no cart, checkout, online payment, instant purchase or online ordering system.

## Main sections
- Hero / brand introduction
- Edible cup flavours
- How it works
- Why CUP2EAT
- Order enquiry form
- Our story
- Instagram gallery
- Customer feedback
- Contact details

## Order enquiry form setup
The order form is ready on the front end. To receive submissions:
1. Set up a form endpoint with your form service or backend.
2. Open `script.js`.
3. In `window.CUP2EAT`, set `formEndpoint` to the endpoint URL.
4. Test a submission before publishing.

Until an endpoint is configured, the form does not send data to CUP2EAT; it will attempt to copy the enquiry text and show a clear message.

## Files
- `index.html` — page content and metadata
- `style.css` — layout and responsive styling
- `script.js` — animations, product interactions and order form
- `assets/` — fonts and product visuals
- `privacy.html` — privacy notice

The Instagram link opens the public profile only. No Instagram DM redirect or floating chat widget is included.
