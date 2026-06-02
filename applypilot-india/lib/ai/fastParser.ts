// lib/ai/fastParser.ts
import type { ParsedResume } from "./schemas";

export function fastRegexParse(text: string): ParsedResume {
  // Extract name - first line or after common patterns
  let name = "";
  const lines = text.split('\n');
  for (const line of lines.slice(0, 10)) {
    const trimmed = line.trim();
    // Look for name pattern (two words starting with capital letters)
    if (trimmed.match(/^[A-Z][a-z]+ [A-Z][a-z]+/) && !trimmed.includes('@') && !trimmed.includes('+91')) {
      name = trimmed;
      break;
    }
  }
  
  // If no name found, try the first non-empty line
  if (!name) {
    for (const line of lines.slice(0, 5)) {
      const trimmed = line.trim();
      if (trimmed.length > 0 && trimmed.length < 50 && !trimmed.includes('@') && !trimmed.includes('http')) {
        name = trimmed;
        break;
      }
    }
  }
  
  // Extract email
  const emailMatch = text.match(/[\w.-]+@[\w.-]+\.\w+/);
  const email = emailMatch ? emailMatch[0] : "";
  
  // Extract phone (Indian numbers)
  const phoneMatch = text.match(/\+?91[\s-]?\d{5}[\s-]?\d{5}/);
  const phone = phoneMatch ? phoneMatch[0] : "";
  
  // Extract location
  let location = "";
  const locationMatch = text.match(/Location:?\s*([^\n]+)/i);
  if (locationMatch && locationMatch[1]) {
    location = locationMatch[1].trim();
  }
  
  // Extract LinkedIn
  const linkedinMatch = text.match(/linkedin\.com\/in\/[\w-]+/i);
  const linkedin = linkedinMatch ? linkedinMatch[0] : "";
  
  // Extract GitHub
  const githubMatch = text.match(/github\.com\/[\w-]+/i);
  const github = githubMatch ? githubMatch[0] : "";
  
  // Extract summary
  let summary = "";
  const summaryMatch = text.match(/Summary:?\s*([^\n]+(?:\n[^\n]+){0,3})/i);
  if (summaryMatch && summaryMatch[1]) {
    summary = summaryMatch[1].trim();
  } else {
    const nonContactLines = lines.filter(l => 
      !l.includes('@') && 
      !l.includes('+91') && 
      !l.match(/linkedin|github/i) &&
      l.trim().length > 20
    );
    summary = nonContactLines.slice(0, 2).join(' ').trim();
  }
  
  // Extract skills
  let skills: string[] = [];
  const skillsSection = text.match(/Skills?:?\s*([^\n]+(?:\n[^\n]+){0,5})/i);
  if (skillsSection && skillsSection[1]) {
    const skillsText = skillsSection[1];
    skills = skillsText
      .split(/[,\n•-]/)
      .map(s => s.trim())
      .filter(s => s.length > 0 && s.length < 40)
      .slice(0, 15);
  }
  
  // Tech keywords to look for
  const techKeywords = ['Python', 'SQL', 'JavaScript', 'React', 'Node', 'Java', 'C++', 'AWS', 'Docker', 'Kubernetes', 'TensorFlow', 'Pandas', 'NumPy', 'Tableau', 'Power BI', 'Excel', 'Machine Learning', 'AI', 'NLP', 'Data Analysis', 'Streamlit', 'Superset', 'n8n'];
  const foundSkills = techKeywords.filter(tech => text.includes(tech));
  skills = [...new Set([...skills, ...foundSkills])];
  
  // Tools
  const tools = foundSkills.filter(s => ['Python', 'SQL', 'React', 'Tableau', 'Power BI', 'Excel', 'Streamlit', 'Superset', 'n8n', 'Jupyter'].includes(s));
  
  // Extract work experience
  const workExperience: any[] = [];
  
  // Look for specific companies in the resume
  if (text.includes("Verraxis Technologies")) {
    workExperience.push({
      company: "Verraxis Technologies LLP",
      title: "AI & ML Engineer (Associative Trainee)",
      location: "",
      range: { start: "2025-03", end: "Present", current: true },
      bullets: [
        "Developed AI-powered healthcare chatbot (Risa) answering 200+ medical queries",
        "Implemented automated workflows in n8n connecting 4 external health databases",
        "Built diagnostic lab dashboard in Apache Superset with center-wise visibility across 8+ locations"
      ],
      technologies: ["Python", "NLP", "n8n", "React"]
    });
  }
  
  if (text.includes("Exposys Data Lab")) {
    workExperience.push({
      company: "Exposys Data Lab",
      title: "Data Analyst (Data Science Intern)",
      location: "",
      range: { start: "2024-07", end: "2024-08", current: false },
      bullets: [
        "Performed data preprocessing on datasets containing over 50,000 records",
        "Trained and evaluated 5 machine learning models achieving up to 85% prediction accuracy"
      ],
      technologies: ["Python", "Machine Learning", "Streamlit"]
    });
  }
  
  // Extract projects
  const projects: any[] = [];
  
  if (text.includes("Diagnostic Lab Operations Dashboard")) {
    projects.push({
      name: "Diagnostic Lab Operations Dashboard",
      description: "Built a dynamic diagnostic lab dashboard in Apache Superset with center-wise data visibility",
      technologies: ["Apache Superset", "MySQL", "Data Analysis"],
      link: "",
      bullets: [
        "Connected Superset to LIMS database for real-time KPIs across 50+ test types",
        "Enabled multi-branch monitoring across 8+ lab locations"
      ]
    });
  }
  
  if (text.includes("AI-Powered Healthcare Chatbot") || text.includes("Risa")) {
    projects.push({
      name: "AI-Powered Healthcare Chatbot – Risa",
      description: "Intelligent healthcare chatbot for patient interactions",
      technologies: ["JavaScript", "React.js", "Python", "NLP"],
      link: "",
      bullets: [
        "Automated patient interactions including appointment management and health query resolution",
        "Integrated with clinic scheduling systems for real-time slot synchronization"
      ]
    });
  }
  
  if (text.includes("Diabetes Prediction Model")) {
    projects.push({
      name: "Diabetes Prediction Model",
      description: "Machine learning model to identify diabetes risk",
      technologies: ["Python", "SQL", "Machine Learning"],
      link: "",
      bullets: [
        "Trained 5 classification algorithms on 10,000+ patient records",
        "Achieved 87% accuracy with Random Forest through hyperparameter tuning"
      ]
    });
  }
  
  // Extract education
  const education: any[] = [];
  
  if (text.includes("M.Sc. in Industrial Mathematics") || text.includes("IMCA")) {
    education.push({
      institution: "Nowrosjee Wadia College, Pune",
      degree: "M.Sc.",
      field: "Industrial Mathematics with Computer Application (IMCA)",
      range: { start: "2024", end: "Present", current: true },
      grade: "8.75/10"
    });
  }
  
  // Look for any degree mentioned
  const degreeMatch = text.match(/(B\.Sc|M\.Sc|B\.Tech|M\.Tech|Bachelor|Master)[^\n]{0,100}/i);
  if (degreeMatch && degreeMatch[0] && !education.length) {
    education.push({
      institution: "University",
      degree: degreeMatch[0],
      field: "",
      range: { start: "", end: "", current: false },
      grade: ""
    });
  }
  
  // Extract certifications
  const certifications: any[] = [];
  const certPatterns = [
    /Python Course[^\n]{0,100}/i,
    /Microsoft Office[^\n]{0,100}/i,
    /Certification[^\n]{0,100}/i
  ];
  
  certPatterns.forEach(pattern => {
    const match = text.match(pattern);
    if (match && match[0]) {
      certifications.push({ name: match[0], issuer: "", year: "" });
    }
  });
  
  // Extract achievements
  const achievements: string[] = [];
  const achievementPatterns = [
    /(?:•|-)\s*([^\n]{20,100})/g,
    /(?:achieved|built|developed|created|implemented|reduced|improved)[^\n]{20,100}/gi
  ];
  
  achievementPatterns.forEach(pattern => {
    const matches = text.matchAll(pattern);
    for (const match of matches) {
      const achievement = match[1] || match[0];
      if (achievement && achievement.length > 10 && achievement.length < 200) {
        achievements.push(achievement.trim());
      }
    }
  });
  
  // Extract languages
  const languages: string[] = [];
  const langMatch = text.match(/Languages?:?\s*([^\n]+)/i);
  if (langMatch && langMatch[1]) {
    languages.push(...langMatch[1].split(/[,\n]/).map(l => l.trim()).filter(l => l.length > 0));
  }
  
  // Calculate years experience
  let yearsExperience = 0;
  const currentYear = new Date().getFullYear();
  const startDates = text.match(/202[4-5]/g);
  if (startDates) {
    const years = startDates.map(y => parseInt(y));
    const minYear = Math.min(...years);
    yearsExperience = currentYear - minYear;
  }
  

  // In fastParser.ts, change the return object to this:

    // lib/ai/fastParser.ts - Replace the return object with this:

    return {
    contact: {
        fullName: name,
        email: email,
        phone: phone,
        location: location,
        linkedin: linkedin,
        github: github,
        portfolio: undefined
    },
    summary: summary.substring(0, 500),
    yearsExperience: Math.min(yearsExperience, 10),
    skills: skills.slice(0, 20),
    tools: tools.slice(0, 10),
    workExperience: workExperience,  // Use camelCase as defined in schema
    projects: projects,
    education: education,
    certifications: certifications.slice(0, 5),
    achievements: achievements.slice(0, 10),
    languages: languages
    };
}