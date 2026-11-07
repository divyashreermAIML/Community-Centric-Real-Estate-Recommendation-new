# Community-Centric Real Estate Recommendation and Decision Support System

## 1. About the Project

The **Community-Centric Real Estate Recommendation and Decision Support System** is a web-based application designed to help users find suitable real estate properties based on their individual needs, budget, location preferences, and community requirements.

Unlike traditional property listing platforms, this system considers community-related factors along with property features to provide explainable recommendations and support better decision-making.

The platform supports different property categories, including student PG accommodations, residential properties, and commercial properties.

## 2. Problem Statement

Finding suitable real estate is often difficult because users must compare multiple property websites and manually evaluate factors such as rent, location, transportation, amenities, and community suitability.

Existing platforms may not provide a combined, transparent evaluation of these factors.

This project addresses this problem through a community-centric recommendation and decision support approach.

## 3. Objectives

- Recommend properties based on user preferences.
- Consider budget, location, amenities, transportation, and community suitability.
- Provide transparent recommendation scores.
- Allow users to compare multiple properties.
- Present property insights through charts and analytics.
- Display property locations using an interactive map.
- Support adding, editing, and deleting property information.

## 4. Key Features

### Home Page
Provides an overview of the platform and its main functionalities.

### Property Search
Allows users to search and filter properties based on their requirements.

### Recommendation Engine
Generates property recommendations using weighted decision factors and displays the score breakdown.

### Property Comparison
Allows users to compare multiple properties based on important attributes.

### Analytics Dashboard
Displays property-related insights using charts, statistics, and visual summaries.

### Map View
Displays property locations on an interactive map.

### Property Management
Allows users to add, edit, and delete property records.

## 5. Recommendation Methodology

The system uses an explainable, weighted, rule-based recommendation approach.

| Evaluation factor | Weight |
|---|---:|
| Budget suitability | 30% |
| Location suitability | 25% |
| Amenities | 20% |
| Transportation | 15% |
| Community suitability | 10% |
| **Total** | **100%** |

The overall suitability score is calculated using:

**Suitability Score =**

( Budget Score × 0.30 ) + ( Location Score × 0.25 ) + ( Amenities Score × 0.20 ) + ( Transport Score × 0.15 ) + ( Community Score × 0.10 )

The resulting score helps users understand why a particular property is recommended.

*Note: This is a weighted, rule-based decision support system, not a trained machine learning model.*

## 6. Technology Stack

- **Frontend:** React and TypeScript
- **Backend:** Node.js
- **Data Visualization:** Chart.js / Recharts
- **Maps:** Leaflet and OpenStreetMap
- **Development Platform:** Google AI Studio
- **Data Storage:** Application-supported local persistence

## 7. Property Categories

The application supports:

1. Student PG Accommodation
2. Residential Properties
3. Commercial Properties

## 8. How to Use

1. Open the application.
2. Navigate to Property Search.
3. Enter your preferences and requirements.
4. View recommended properties.
5. Examine recommendation score breakdowns.
6. Compare properties using the Compare section.
7. Explore locations through Map View.
8. View property insights in the Analytics Dashboard.
9. Manage property records through Manage Data.

## 9. Data and Limitations

- The application may use sample property records for demonstration.
- Sample locations and property details should not be treated as verified real-world listings.
- Recommendation scores depend on the available property information and selected weights.
- The system provides decision support and does not guarantee property quality, legal verification, or investment returns.

## 10. Future Enhancements

- Integration with verified real estate datasets.
- User registration and authentication.
- Advanced community suitability analysis.
- Multilingual support.
- Improved location-based recommendations.
- Integration with real-time property information.
- Advanced machine learning models after collecting suitable validated data.

## 11. Team Contributions

The project is developed as a collaborative academic project.

Team members contribute to requirements analysis, application design, recommendation methodology, development, testing, documentation, and validation.

Individual responsibilities and contributions should be documented by the team.

## 12. Development Transparency

AI-assisted development tools were used during application development. The project team defined the problem, selected the recommendation factors, reviewed and tested the generated implementation, and evaluated the application functionality.

The team is responsible for understanding, validating, and presenting the final implementation.

## 13. Conclusion

The Community-Centric Real Estate Recommendation and Decision Support System aims to make property selection more understandable and convenient by combining property search, community-related factors, explainable recommendations, property comparison, analytics, and map-based exploration.

The project provides a foundation for more transparent and community-oriented real estate decision-making.

---

**Project Type:** Academic Project  
**Domain:** Artificial Intelligence and Machine Learning / Real Estate  
**Development Platform:** Google AI Studio  
**Repository:** Community-Centric-Real-Estate-Recommendation
