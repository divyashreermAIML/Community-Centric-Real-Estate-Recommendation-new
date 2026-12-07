# CivicRealms BLR
### Community-Centric Real Estate Recommendation and Property Decision Support System

**CivicRealms BLR** is a Bengaluru-first real-estate marketplace and decision-support platform that combines Multi-Criteria Decision Analysis (MCDA), explainable rental price estimation, locality financial intelligence, interactive property discovery, and transparent data provenance across Buy, Rent, and Investment workflows.

The platform is designed to help property seekers make informed decisions by evaluating affordability, location, amenities, transportation, and community-related factors. It also provides property providers and administrators with structured listing management and moderation workflows.

**GitHub Repository:** [Community-Centric Real-Estate Recommendation](https://github.com/divyashreermAIML/Community-Centric-Real-Estate-Recommendation)

---

## 1. Project Overview and Problem Statement

Finding a suitable property in Bengaluru can be challenging because property information is distributed across different platforms, rental estimates may lack transparency, and users often have limited information about neighbourhood livability and transportation accessibility.

Traditional property-search systems primarily focus on basic filters such as rent, location, and number of bedrooms. They may not explain why a particular property is suitable for a user's requirements or clearly distinguish verified information from sample and historical records.

CivicRealms BLR addresses these challenges through an integrated property discovery and decision-support platform.

The system combines:

- Unified Buy, Rent, and Investment discovery across seven Bengaluru property categories.
- Explainable Multi-Criteria Decision Analysis (MCDA) ranking.
- Constraint-based property filtering and recommendation generation.
- Rental price estimation using a trained Random Forest Regression model.
- Locality-level financial calculators and investment insights.
- Role-based workflows for property seekers, providers, and administrators.
- Transparent disclosure of verified, original-source, illustrative, historical, and unavailable data.

---

## 2. Project Objectives

The major objectives are:

1. Develop a community-centric real-estate decision-support platform.
2. Provide property search based on user preferences and requirements.
3. Generate explainable property recommendations using multiple decision criteria.
4. Support side-by-side comparison of properties.
5. Incorporate machine learning for historical rental price estimation.
6. Provide locality-related financial and transportation insights.
7. Implement role-based property submission, administration, and moderation.
8. Maintain transparency regarding property data sources and limitations.

---

## 3. Core Features and Implemented Modules

### 3.1 Marketplace Coverage

The platform supports seven property categories.

**Residential**
- Residential Apartments
- Independent Houses and Villas
- PG and Co-Living

**Commercial and Land**
- Commercial Office Spaces
- Shops and Retail Spaces
- Plots and Land
- Industrial Properties

The application supports Rent/Lease and Buy/For Sale workflows with transaction-aware budgets and property information.

### 3.2 Seeker Discovery and Decision Tools

**Seeker Onboarding Wizard**

Collects buyer, renter, and investor preferences, including:
- Target localities
- Budget range
- BHK preferences
- Furnishing preferences
- Commute priorities
- Property requirements

**Hybrid Property Search (`/search`)**

Provides multi-filter property discovery using:
- Transaction type
- Marketplace segment
- Property subtype
- Locality
- BHK configuration
- Furnishing
- Budget range
- Area in square feet
- Metro connectivity
- Data provenance
- Amenities with Match All and Match Any options

Additional capabilities include sorting and pagination.

**Explainable Recommendations (`/recommend`)**

The recommendation engine combines constraint-based eligibility filtering with a transparent five-factor MCDA ranking approach.

The standard scoring weights are:

| Criterion | Weight |
|---|---:|
| Budget | 30% |
| Location | 25% |
| Amenities | 20% |
| Transport | 15% |
| Community | 10% |

Additional functionality:
- Strict locality and category filtering before MCDA ranking.
- Strict maximum-budget validation.
- Normalized locality matching.
- Separate Exact Matching Recommendations and Relaxed Alternatives sections.
- Explanations identifying which constraints are relaxed for alternatives.
- Expandable per-criterion score breakdowns.
- Unknown-data handling without automatically treating missing information as zero.
- Bounded ML fairness adjustment of up to ±2.5 points.

The recommendation interface is designed to distinguish properties satisfying all enabled constraints from alternatives that relax one or more constraints.

**Important:** The latest recommendation changes have been implemented in the development project, but final verification on the published application remains pending.

**Interactive Map (`/map`)**

- OpenStreetMap and Leaflet-based property map.
- Locality and category filters.
- Property inspection drawer.
- Approximate coordinate provenance disclosure.
- Three-corridor comparison.

**Property Intelligence (`/intelligence`)**

Provides:
- EMI and total acquisition cost calculator.
- Karnataka stamp duty and registration estimates.
- Five-year investor ROI projection.
- Rental yield analysis.
- Comparable property information.
- Historical ML rental estimation.

**Property Comparison (`/compare`) and 360° Tours (`/tours`)**

- Side-by-side comparison of up to four properties.
- Financial, transportation, and livability criteria.
- Interactive drag-to-pan 360° demonstration tours.
- Stereo split-screen VR preview.
- Media provenance disclosures.

**Watchlist, Enquiries and Reporting**

- Property watchlist functionality.
- Portal enquiry submission.
- Provider contact disclosures.
- Reporting of property data discrepancies for moderation.

### 3.3 Property Provider and Administrator Workflows

**Property Provider**

Providers can:
- Create property listings.
- Edit and delete their own listings.
- View incoming enquiries.
- Manage enquiry statuses: Open, Responded, and Closed.
- Select an account classification.

Supported provider classifications include:
- Individual Owner
- Landlord
- Real-Estate Agent / Broker
- Builder / Developer
- PG and Co-Living Operator

New owner submissions default to Pending Audit and unpublished status.

**Platform Administrator**

Administrative functionality includes:

- Listing review and moderation.
- Approval and rejection with reasons.
- Requesting listing changes.
- Publishing and unpublishing properties.
- Restoring sample entries.
- Verification audit history.
- Genuine CSV import pipeline.
- Duplicate detection and validation.
- Platform analytics.
- Feedback and reports.
- User directory.
- Database migration console.

The audit trail records property lifecycle events such as submission, approval, rejection, changes requested, publication, and unpublication.

---

## 4. Property Recommendation Methodology

CivicRealms BLR uses a two-stage recommendation process.

### Stage 1: Eligibility Filtering

User preferences are applied to determine which properties qualify for exact matching.

Constraints may include:
- Selected locality
- Property category
- Maximum budget
- Transaction type
- Other enabled property requirements

Strict constraints are applied before ranking.

### Stage 2: MCDA Ranking

Eligible properties are ranked using five normalized criteria:

1. Budget suitability
2. Location suitability
3. Amenity availability
4. Transportation accessibility
5. Community-related score

The system uses Simple Additive Weighting (SAW) to calculate a suitability score.

When information is unknown, the engine handles unavailable factors transparently rather than automatically penalizing them as zero.

### Explainability

Users can inspect:
- Overall suitability score.
- Individual criterion contributions.
- Matched amenities.
- Budget differences.
- Transportation information.
- Community-related information.
- ML rental benchmark where applicable.

### Exact Matches and Relaxed Alternatives

The recommendation interface separates:

**Exact Matching Recommendations:** Properties satisfying all enabled strict constraints.

**Relaxed Alternatives:** Properties that may not satisfy every selected constraint but are displayed separately with explanations of the relaxed conditions.

When no exact matches exist, the system should display an appropriate empty state rather than mixing unsuitable properties into exact matches.

---

## 5. System Architecture and Technology Stack

The application follows a modular frontend, backend, database, and machine-learning architecture.

### Technology Stack

| Component | Technology |
|---|---|
| Development Environment | Google AI Studio Build |
| Frontend | React 19 |
| Programming Language | TypeScript |
| Build Tool | Vite 8 |
| Styling | Tailwind CSS v4 |
| Icons | Lucide React |
| Backend Runtime | Node.js v22 |
| Backend Framework | Express 4 |
| Session Management | express-session |
| Database | Supabase PostgreSQL |
| Database Access | Supabase REST and PostgreSQL Pool |
| Authentication | Application authentication and session management |
| Machine Learning | Python, Scikit-learn |
| ML Inference | TypeScript Random Forest inference |
| Recommendation | Rule-based filtering and MCDA |
| Mapping | OpenStreetMap and Leaflet |
| Charts | Chart.js |
| Version Control | Git and GitHub |

### Architecture Layers

**Frontend Layer**
- User interface
- Search and discovery
- Recommendations
- Comparison
- Map
- Analytics
- User dashboards

**Backend Layer**
- Authentication
- Property management
- Recommendation APIs
- MCDA ranking
- Rental price prediction
- Administrative moderation

**Database Layer**
- User information
- Property information
- Verification records
- Enquiries
- Market-related information
- User preferences and saved properties

**Machine Learning Layer**
- Historical rental dataset
- Trained Random Forest model
- Rental price inference
- Prediction evaluation

---

## 6. Database Schema and Migrations

SQL migrations are maintained under `supabase/migrations/`.

The existing migration files include:

| Migration | Purpose |
|---|---|
| `001_phase2_schema.sql` | Core relational schema, users, owner profiles, properties, images, verification logs, enquiries, feedback, sessions, indexes, triggers, and RLS policies |
| `002_current_rental_market.sql` | Current rental market snapshot table and RLS policies |
| `003_genuine_properties.sql` | Genuine CSV import tables, verification logs, policies, and triggers |
| `004_verification_log_publication_fields.sql` | Adds publication transition fields to verification logs |
| `005_user_preferences_and_metrics.sql` | Adds user preferences, saved properties, and property view metrics |

### Preference Persistence

The latest application implementation introduces authenticated recommendation preference endpoints:

`/api/auth/recommendation-preferences`

The intended behaviour is:
- Save recommendation preferences for signed-in users.
- Restore saved preferences after refreshing the application.
- Isolate preferences between different accounts.
- Provide explicit success or failure feedback.
- Keep guest browser storage separate from authenticated user preferences.

**Live database dependency:** Migration `005_user_preferences_and_metrics.sql` has not yet been confirmed as applied in the live Supabase project. Therefore, authenticated preference persistence remains dependent on this migration and its successful verification.

Do not assume that preference persistence is fully operational in the published application until the database dependency is resolved and tested.

---

## 7. Machine Learning Approach

### Rental Price Prediction

The platform uses a Random Forest Regression model for historical rental price estimation.

The model was trained using historical Bengaluru residential rental records.

### Dataset Information

| Parameter | Value |
|---|---|
| Dataset | Historical Bengaluru rental dataset |
| Total cleaned records | 879 |
| Training records | 700 |
| Testing records | 179 |
| Split | 80:20 |
| Random seed | 42 |
| Model | Random Forest Regressor |
| Number of trees | 120 |
| Data period | April–July 2022 |

### Model Evaluation Results

| Evaluation Metric | Result |
|---|---:|
| MAE | ₹5,682 |
| Median Absolute Error | ₹2,300 |
| RMSE | ₹12,396 |
| R² Score | 0.8118 |
| Log R² | 0.845 |

### Metric Interpretation

**Mean Absolute Error (MAE):** Measures the average absolute difference between actual and predicted rental prices.

**Median Absolute Error:** Represents the median absolute prediction error.

**Root Mean Squared Error (RMSE):** Measures prediction error while giving larger errors greater importance.

**R² Score:** Measures how well the model explains variation in the target variable.

### Important ML Limitations

- The model is trained on historical 2022 records.
- Predictions are historical analytical estimates, not current market quotations.
- The model does not guarantee actual property rental prices.
- Commercial, industrial, PG, and plot listings require explicit non-residential reference disclosures.
- Model predictions should not be interpreted as verified live valuations.

---

## 8. Data Provenance and Transparency

The platform distinguishes five data provenance states.

### 1. Verified

Admin-approved owner, agent, or partner submissions.

### 2. Original Source

Unaltered fields from original CSV or source datasets.

### 3. Illustrative Demo

Demonstration records and illustrative enrichments such as:
- Property images
- Community scores
- Deposits
- Tours
- Some amenities and location information

These records must remain clearly labelled as sample or demonstration data.

### 4. Historical

The 879 historical rental records from April–July 2022.

These are isolated under Historical Insights and are not represented as current listings.

### 5. Unavailable

Missing information is not presented as verified.

Unavailable fields must not receive fabricated:
- Property photographs
- GPS coordinates
- Contact details
- Verification claims
- Scores presented as measured facts

Data provenance is an important part of the platform's transparency design.

---

## 9. Security Architecture

The application includes security mechanisms such as:

- Password hashing using Node.js crypto.scrypt with random per-user salts.
- Timing-safe password verification.
- Server-side validation of administrator invitation codes.
- Secure session cookie configuration.
- Session regeneration during authentication-related changes.
- Server-side session verification.
- Origin and Referer validation on mutating API routes.
- URL sanitization for images and virtual tour media.
- Rate limiting for login, registration, and enquiry endpoints.
- PostgreSQL Row-Level Security policies.

Sensitive environment variables and credentials must never be committed to a public GitHub repository.

---

## 10. Testing and Verification

The project includes manual functional testing and automated testing.

### Manual Testing Areas

| Module | Testing Area |
|---|---|
| Website | Loading and navigation |
| Search | Property search and filters |
| Comparison | Add, compare, and remove properties |
| Recommendations | Recommendation generation and filtering |
| Budget | Strict maximum-budget validation |
| Provider | Property listing submission |
| Admin | Listing approval and publication |
| Seeker | Visibility of approved listings |

### Automated Testing

Existing automated test suites cover:

- Security
- Profile and sessions
- Bengaluru data
- MCDA
- Search
- Role access
- Machine learning
- Current market
- Genuine property import
- Startup upgrade
- Demo enrichment
- Provider contact
- Admin moderation
- Finalisation

Previously reported verification results included:

- TypeScript checking: Passed.
- Vite production build: Passed.
- Existing automated test suites: Passed in the reported development verification.

The latest recommendation changes were also reported as passing TypeScript checks, production compilation, and automated tests, but a subsequent execution reported one error. Therefore, the latest complete verification status remains pending.

Live Supabase RLS verification requires the relevant environment configuration.

**Testing note:** Automated development tests and manual tests on the published website are separate. Passing one does not automatically establish that every production workflow is working.

---

## 11. Local Setup and Execution

### Prerequisites

- Node.js v22
- npm
- Supabase project and required configuration

### Installation

```bash
npm install
```

### Environment Configuration

Create a `.env` file using `.env.example` as a reference.

Configure the required environment variables:

```env
SUPABASE_URL=
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
SESSION_SECRET=
ADMIN_INVITE_CODE=
DATABASE_URL=
PORT=3000
```

Never publish actual credentials or secret values.

### Development Server

```bash
npm run dev
```

### Production Build

```bash
npm run build
```

### Production Start

```bash
npm start
```

The production server uses Node.js v22 and the application's configured runtime.

### Database Setup

Apply the required SQL migrations in the correct order after reviewing the SQL and configuring the live Supabase project.

Do not assume that every migration has already been applied in every environment.

---

## 12. End-to-End Demonstration Flow

The following sequence can be used to demonstrate the application.

### Step 1: Home and Search

- Open the homepage.
- Switch between Buy and Rent.
- Explore the seven property categories.
- Apply locality and budget filters.
- Inspect property provenance labels.

### Step 2: Property Details

- Open a sample property.
- Review property details and amenities.
- Explore the illustrative livability information.
- Inspect deposit and financial calculators.
- Explore the demonstration tour.
- Review provider-contact disclosures.

### Step 3: Recommendations and Comparison

- Open the Recommendations page.
- Select a seeker persona.
- Configure locality, category, and budget.
- Generate recommendations.
- Inspect suitability scores and explanations.
- View exact matches separately from relaxed alternatives.
- Compare selected properties.

### Step 4: Property Intelligence and Map

- Explore EMI calculations.
- Review stamp duty and registration estimates.
- Inspect investor ROI projections.
- Explore property map pins and locality information.

### Step 5: Historical Insights

- Open Historical Insights.
- Explore the 879 historical Bengaluru rental records.
- Review the historical-data disclosure.

### Step 6: Provider and Administrator Workflow

- Sign in as a property provider.
- Submit a new property listing.
- Verify that it starts as Pending Audit and unpublished.
- Sign in as an administrator.
- Review the pending listing.
- Approve or reject the listing.
- Inspect the audit history.
- Confirm the visibility of approved and published listings.

---

## 13. Limitations

CivicRealms BLR is an academic project prototype and has the following limitations:

1. The application does not represent a complete live real-estate marketplace.
2. Sample and demonstration property records are not guaranteed to be genuine available properties.
3. Historical rental records do not represent current market prices.
4. Some property images, community scores, deposits, amenities, and location details are illustrative.
5. Approximate GPS coordinates should not be interpreted as exact property locations.
6. Direct owner contact and live property availability are not guaranteed.
7. Preference persistence for authenticated users depends on the pending live database migration and verification.
8. The rental prediction model requires updated data and further validation for present-day market conditions.

---

## 14. Future Enhancements

Possible future improvements include:

- Integration with verified and regularly updated property datasets.
- Improved real-time property availability.
- Enhanced locality and transportation datasets.
- Expanded rental price training data.
- Improved recommendation personalization.
- Enhanced mobile accessibility.
- Additional neighbourhood and community intelligence.
- Production-ready enquiry and communication integration.
- Complete cloud database persistence and deployment validation.

---

## 15. Project Outcome

CivicRealms BLR demonstrates the integration of web technologies, database management, rule-based filtering, Multi-Criteria Decision Analysis, and machine learning for real-estate decision support.

By combining affordability, locality, amenities, transportation, and community-related factors, the platform aims to make property evaluation more transparent and structured.

The project provides an academic prototype of how explainable AI and data-driven techniques can support property discovery and informed decision-making.

---

## 16. Project Information

| Detail | Information |
|---|---|
| Project Name | CivicRealms BLR |
| Project Title | Community-Centric Real Estate Recommendation and Property Decision Support System |
| Domain | Artificial Intelligence and Machine Learning |
| Development Platform | Google AI Studio Build |
| Frontend | React and TypeScript |
| Backend | Node.js and Express |
| Database | Supabase PostgreSQL |
| ML Algorithm | Random Forest Regression |
| Recommendation Method | Rule-Based Filtering and MCDA |
| Version Control | Git and GitHub |

---

*Academic project prototype. All property availability, pricing, contact, and location information should be independently verified before real-world property decisions.*
