
# Community-Centric Real Estate Recommendation and Decision Support System

A web-based academic project that helps users discover, compare, and evaluate residential and commercial properties using personalized preferences, explainable recommendations, and historical rental insights.

---

## 1. Project Overview

The Community-Centric Real Estate Recommendation and Decision Support System is designed to simplify the property-selection process.

Traditional property searches often focus mainly on rent and location. However, selecting a suitable property also requires considering budget, property configuration, furnishing, amenities, transport availability, and community-related information.

This project integrates property search, multi-criteria recommendation, rental price estimation, comparison, and analytics into a single platform.

The system aims to support informed property decisions through transparent and explainable recommendations.

## 2. Problem Statement

Finding a suitable property can be challenging because users need to evaluate multiple factors simultaneously.

Existing property-search approaches may provide large numbers of listings without sufficiently explaining why a particular property is suitable for an individual user.

Users may also face difficulties comparing properties, understanding rental trends, and identifying relevant information about different localities.

This project addresses these challenges by providing an integrated decision-support platform that considers multiple property attributes and user preferences.

## 3. Objectives

- Develop a user-friendly real-estate decision-support application.
- Support residential, student PG, and commercial property categories.
- Enable property search using multiple filters.
- Provide personalized and explainable property recommendations.
- Estimate rental prices using Machine Learning.
- Allow users to compare properties.
- Provide map-based property exploration.
- Present historical Bengaluru rental insights.
- Maintain transparency regarding property data and verification status.

## 4. Key Features

### Property Search and Filtering
- Search properties by locality and category.
- Filter by budget, configuration, furnishing, and amenities.
- Support different requirements for residential, PG, and commercial properties.

### Personalized Recommendations
- Recommend properties based on user preferences.
- Use Multi-Criteria Decision Analysis (MCDA).
- Provide explainable suitability scores.
- Rank properties according to relevant criteria.

### Rental Price Estimation
- Use a Random Forest regression model.
- Estimate rental prices using property-related features.
- Present predictions as estimates rather than guaranteed prices.

### Property Comparison
- Compare multiple properties.
- Review important attributes side by side.
- Support more informed decision-making.

### Map-Based Exploration
- Explore properties geographically.
- Display available location information.
- Avoid presenting unverified coordinates or distances as factual.

### Historical Market Analytics
- Analyze historical Bengaluru rental data.
- Display aggregate rental insights.
- Help users understand historical price patterns.

### User and Administrative Features
- User profiles and authentication.
- Enquiry-related functionality.
- Role-based access control.
- Genuine property import and verification workflow.
- Administrative moderation of property records.

## 5. Property Categories

The application supports the following categories:

### Residential
- Apartments
- Houses and villas
- BHK-based property search

### Student PG
- Student accommodation
- Room-sharing preferences
- Furnishing and amenity-based search

### Commercial
- Offices
- Coworking spaces
- Shops and other commercial spaces

## 6. Recommendation Methodology

The recommendation system uses Multi-Criteria Decision Analysis (MCDA).

Instead of ranking properties based only on rental price, the system considers multiple criteria according to user preferences.

The recommendation process includes:

1. Collect user preferences.
2. Apply relevant property filters.
3. Evaluate available property attributes.
4. Calculate suitability using multiple criteria.
5. Rank eligible properties.
6. Present recommendations with explanations.

The system is designed to handle unavailable or unverified information carefully. Missing information is not treated as confirmed positive or negative evidence.

## 7. Machine Learning – Rent Prediction

The project includes a Random Forest regression model for rental price estimation.

### Model Configuration

| Parameter | Value |
|---|---|
| Algorithm | Random Forest Regression |
| Number of Trees | 120 |
| Training Samples | 700 |
| Testing Samples | 179 |
| Dataset | Historical Bengaluru rental records |

### Evaluation Results

| Metric | Result |
|---|---:|
| Mean Absolute Error (MAE) | ₹5,682 |
| Root Mean Square Error (RMSE) | ₹12,396 |
| R² Score | 0.8118 |

The R² score indicates the model's fit to the evaluation data. It should not be interpreted as prediction accuracy.

Rental estimates are intended for academic decision support and may differ from actual current rental prices.

## 8. Dataset

The project uses historical Bengaluru rental data containing 879 records from April–July 2022.

The dataset is used for:

- Historical rental analysis
- Data preprocessing
- Feature analysis
- Rental price model training and evaluation

### Data Transparency

Historical records are used only for academic analysis.

They do not represent current property availability or current market prices.

Historical rental records are kept separate from public property search, recommendations, comparisons, maps, and enquiries.

Available property listings may include academic sample or illustrative demonstration data unless explicitly verified.

The project does not fabricate community livability scores, GPS coordinates, amenities, security deposits, or property photographs when these are unavailable from the source data.

## 9. Technology Stack

### Frontend
- React
- Vite
- TypeScript

### Backend
- Node.js
- Express

### Database
- Supabase PostgreSQL

### Machine Learning
- Python
- Scikit-learn
- Random Forest Regression

### Mapping
- Leaflet
- OpenStreetMap

## 10. System Architecture

The application follows a client-server architecture.

```text
User
 |
 v
React + Vite + TypeScript Frontend
 |
 v
Node.js + Express Backend
 |
 +--------------------------+
 |                          |
 v                          v
Supabase PostgreSQL     ML Prediction Module
 |                          |
 v                          v
Property Data          Random Forest Model
 |
 v
MCDA Recommendation Engine
 |
 v
Ranked Properties, Comparison and Analytics
```

## 11. Testing and Verification

The application has undergone end-to-end verification.

| Test Category | Result |
|---|---|
| User Flows | 10 verified |
| Search Tests | 17/17 passed |
| MCDA Tests | 10/10 passed |
| TypeScript Checks | Passed |
| Production Build | Passed |

Additional testing includes:

- Property search and filtering
- Recommendation ranking
- Rental price prediction
- API response validation
- Authentication and access control
- Genuine property import validation
- Administrative approval workflow

These results represent the reported project verification status.

## 12. Genuine Property Verification

The project includes a workflow for importing and verifying genuine property records.

The workflow supports:

- CSV-based property import
- Data validation
- Duplicate detection
- Import preview
- Administrative review
- Approval or rejection
- Publication of approved listings

Genuine property records are intended to be published only after the required verification and approval process.

The genuine property inventory is currently empty. The import and verification workflow is implemented for future use.

## 13. Societal Contribution

The project aims to support different groups of users.

### Students
Helps students explore PG accommodation according to budget, locality, and amenities.

### Families
Supports the search for residential properties based on household requirements.

### Working Professionals
Helps compare properties based on budget, location, furnishing, and available facilities.

### Small Businesses
Supports the exploration of commercial spaces according to business requirements.

The project promotes informed property selection through organized information and explainable recommendations.

## 14. Sustainability

The project encourages responsible and transparent property information management.

Its sustainability-related objectives include:

- Reducing unnecessary manual property comparison.
- Supporting informed locality and property selection.
- Encouraging verified property information.
- Maintaining data transparency.
- Avoiding unsupported claims about property facilities or community conditions.

## 15. Limitations

- Historical rental data represents April–July 2022.
- Historical records do not indicate current market availability.
- Sample and illustrative properties are not verified live listings.
- Genuine property inventory is currently empty.
- Rental predictions are estimates and may differ from actual market prices.
- Recommendations depend on the availability and reliability of property information.
- Community-related information may be limited when reliable data is unavailable.

## 16. Future Scope

The project can be extended through:

- Integration of verified live property listings.
- Expansion to additional cities and localities.
- Development of a mobile application.
- Improved rental prediction models.
- More advanced recommendation techniques.
- Community feedback and property verification.
- Additional locality and transport insights.
- Improved user experience and accessibility.

## 17. Academic Purpose

This project is developed as an academic decision-support prototype.

It demonstrates the application of web technologies, database management, data analysis, Machine Learning, and multi-criteria recommendation techniques to a real-world property-selection problem.

The system is intended to support research, learning, and informed decision-making rather than replace professional property verification or financial advice.

## 18. Project Repository

GitHub Repository:

https://github.com/divyashreermAIML/Community-Centric-Real-Estate-Recommendation

## 19. Conclusion

The Community-Centric Real Estate Recommendation and Decision Support System provides an integrated platform for searching, comparing, and evaluating properties.

By combining explainable MCDA recommendations, rental price estimation, historical market analysis, and property comparison, the project aims to make property selection more convenient and transparent.

The application demonstrates how data-driven techniques can support user-centric real-estate decisions while maintaining responsible data practices.

---

**Developed as a Community Project – Mini Project Review 3**

Department of Artificial Intelligence and Machine Learning  
CMR Institute of Technology, Bengaluru  
Academic Year 2026–2027
